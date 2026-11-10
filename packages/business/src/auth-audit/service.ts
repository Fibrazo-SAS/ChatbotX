import { db } from "@chatbotx.io/database/client"
import {
  type AuthAuditChannel,
  type AuthAuditCountry,
  type AuthAuditEvent,
  type AuthAuditMethod,
  type AuthAuditResult,
  ROOT_TENANT_ID,
} from "@chatbotx.io/database/partials"
import { authAuditLogModel } from "@chatbotx.io/database/schema"
import {
  and,
  desc,
  eq,
  getTableColumns,
  gte,
  ilike,
  lt,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm"
import { normalizeError } from "universal-error-normalizer"
import { logger } from "../logger"

export type AuthAuditRecordInput = {
  tenantId: string
  event: AuthAuditEvent
  result: AuthAuditResult
  country: AuthAuditCountry
  createdAt?: Date
  userId?: string | null
  userName?: string | null
  userEmail?: string | null
  attemptedIdentifier?: string | null
  method?: AuthAuditMethod | null
  channel?: AuthAuditChannel | null
  targetUserId?: string | null
  targetUserName?: string | null
  targetUserEmail?: string | null
  reason?: string | null
  ipAddress?: string | null
  userAgent?: string | null
  actorUserId?: string | null
  actorUserName?: string | null
  actorUserEmail?: string | null
}

export type AuthAuditFilters = {
  user?: string
  from?: Date
  to?: Date
  country?: AuthAuditCountry
  event?: AuthAuditEvent
  result?: AuthAuditResult
  reason?: string
  method?: AuthAuditMethod
  ipAddress?: string
}

export type AuthAuditCursor = { createdAt: string; id: string }

const BIGINT_ID = /^\d+$/
const PRECISE_TIMESTAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/
const MAX_BIGINT_ID = 9_223_372_036_854_775_807n

const contains = (text: string) =>
  `%${text.trim().replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`

class AuthAuditService {
  /** Best-effort insert: an audit outage must not block authentication. */
  async record({ tenantId, ...entry }: AuthAuditRecordInput): Promise<void> {
    if (tenantId !== ROOT_TENANT_ID) {
      return
    }

    try {
      await db.insert(authAuditLogModel).values(entry)
    } catch (error) {
      logger.error(
        { err: normalizeError(error), event: entry.event },
        "Authentication audit INSERT failed",
      )
    }
  }

  /** Caller must authorize the requesting platform user before calling this. */
  async listAuthAuditLogs(input: {
    filters?: AuthAuditFilters
    cursor?: AuthAuditCursor
    asOf?: Date
    limit: number
  }) {
    const { filters = {}, cursor, asOf } = input
    const limit = Number.isFinite(input.limit)
      ? Math.max(1, Math.min(Math.floor(input.limit), 500))
      : 50
    const clauses: SQL[] = []

    if (filters.user?.trim()) {
      const match = contains(filters.user)
      const userMatch = or(
        ilike(authAuditLogModel.userName, match),
        ilike(authAuditLogModel.userEmail, match),
        ilike(authAuditLogModel.attemptedIdentifier, match),
      )
      if (userMatch) {
        clauses.push(userMatch)
      }
    }
    if (filters.from) {
      clauses.push(gte(authAuditLogModel.createdAt, filters.from))
    }
    if (filters.to) {
      clauses.push(lte(authAuditLogModel.createdAt, filters.to))
    }
    if (asOf) {
      clauses.push(lte(authAuditLogModel.createdAt, asOf))
    }
    if (filters.country) {
      clauses.push(eq(authAuditLogModel.country, filters.country))
    }
    if (filters.event) {
      clauses.push(eq(authAuditLogModel.event, filters.event))
    }
    if (filters.result) {
      clauses.push(eq(authAuditLogModel.result, filters.result))
    }
    if (filters.reason?.trim()) {
      clauses.push(ilike(authAuditLogModel.reason, contains(filters.reason)))
    }
    if (filters.method) {
      clauses.push(eq(authAuditLogModel.method, filters.method))
    }
    if (filters.ipAddress?.trim()) {
      clauses.push(
        ilike(authAuditLogModel.ipAddress, contains(filters.ipAddress)),
      )
    }
    if (cursor) {
      const createdAt = new Date(cursor.createdAt)
      if (
        !(
          PRECISE_TIMESTAMP.test(cursor.createdAt) &&
          Number.isFinite(createdAt.getTime()) &&
          cursor.id.length <= 19 &&
          BIGINT_ID.test(cursor.id) &&
          BigInt(cursor.id) > 0n &&
          BigInt(cursor.id) <= MAX_BIGINT_ID
        )
      ) {
        throw new Error("Invalid audit cursor")
      }
      // JS Date rounds PostgreSQL microseconds. Keep the precise cursor in SQL.
      const preciseTime = sql`${cursor.createdAt}::timestamptz`
      const beforeCursor = or(
        lt(authAuditLogModel.createdAt, preciseTime),
        and(
          eq(authAuditLogModel.createdAt, preciseTime),
          lt(authAuditLogModel.id, cursor.id),
        ),
      )
      if (beforeCursor) {
        clauses.push(beforeCursor)
      }
    }

    const rows = await db
      .select({
        ...getTableColumns(authAuditLogModel),
        cursorCreatedAt: sql<string>`to_char(${authAuditLogModel.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      })
      .from(authAuditLogModel)
      .where(and(...clauses))
      .orderBy(desc(authAuditLogModel.createdAt), desc(authAuditLogModel.id))
      .limit(limit + 1)
    const page = rows.slice(0, limit)
    const last = page.at(-1)
    const items = page.map(({ cursorCreatedAt, ...entry }) => entry)
    return {
      items,
      nextCursor:
        rows.length > limit && last
          ? { createdAt: last.cursorCreatedAt, id: last.id }
          : undefined,
    }
  }
}

export const authAuditService = new AuthAuditService()
