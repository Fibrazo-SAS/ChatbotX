import { createId } from "@chatbotx.io/utils"
import { index, pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core"
import {
  authAuditChannelValues,
  authAuditCountryValues,
  authAuditEventValues,
  authAuditMethodValues,
  authAuditResultValues,
} from "../partials/auth-audit"
import { bigintAsString, timestampConfig } from "../partials/shared"

export const authAuditEvent = pgEnum("authAuditEvent", authAuditEventValues)
export const authAuditResult = pgEnum("authAuditResult", authAuditResultValues)
export const authAuditMethod = pgEnum("authAuditMethod", authAuditMethodValues)
export const authAuditChannel = pgEnum(
  "authAuditChannel",
  authAuditChannelValues,
)
export const authAuditCountry = pgEnum(
  "authAuditCountry",
  authAuditCountryValues,
)

/**
 * Platform authentication history. Identity columns are snapshots, not foreign
 * keys: deleting/renaming a user must not alter an existing audit record.
 * Unlike sharedColumns, this table has no updatedAt; its migration rejects
 * UPDATE/DELETE at the database boundary.
 */
export const authAuditLogModel = pgTable(
  "AuthAuditLog",
  {
    id: bigintAsString()
      .primaryKey()
      .$defaultFn(() => createId()),
    createdAt: timestamp(timestampConfig).defaultNow().notNull(),
    country: authAuditCountry().notNull(),
    userId: bigintAsString(),
    userName: text(),
    userEmail: text(),
    attemptedIdentifier: text(),
    method: authAuditMethod(),
    channel: authAuditChannel(),
    targetUserId: bigintAsString(),
    targetUserName: text(),
    targetUserEmail: text(),
    event: authAuditEvent().notNull(),
    result: authAuditResult().notNull(),
    reason: text(),
    ipAddress: text(),
    userAgent: text(),
    actorUserId: bigintAsString(),
    actorUserName: text(),
    actorUserEmail: text(),
  },
  (table) => [
    index("AuthAuditLog_createdAt_id_idx").on(
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index("AuthAuditLog_country_createdAt_idx").on(
      table.country,
      table.createdAt.desc(),
    ),
    index("AuthAuditLog_event_createdAt_idx").on(
      table.event,
      table.createdAt.desc(),
    ),
    index("AuthAuditLog_result_createdAt_idx").on(
      table.result,
      table.createdAt.desc(),
    ),
    index("AuthAuditLog_userEmail_createdAt_idx").on(
      table.userEmail,
      table.createdAt.desc(),
    ),
    index("AuthAuditLog_attemptedIdentifier_createdAt_idx").on(
      table.attemptedIdentifier,
      table.createdAt.desc(),
    ),
    index("AuthAuditLog_ipAddress_createdAt_idx").on(
      table.ipAddress,
      table.createdAt.desc(),
    ),
  ],
)
