import { authAuditService, userService } from "@chatbotx.io/business"
import type { AuthAuditLogModel } from "@chatbotx.io/database/types"
import { sendAuthAuditExportEmail } from "@chatbotx.io/mail"
import {
  type JobExportAuthAudit,
  jobExportAuthAuditDataSchema,
} from "@chatbotx.io/worker-config"
import { type Job, UnrecoverableError } from "bullmq"
import { logger } from "../../lib/logger"

// Small enough for conservative SMTP attachment limits (base64 adds ~33%).
// The entire attachment stays bounded in memory, including the final Buffer.
const MAX_CSV_BYTES = 5 * 1024 * 1024
const MAX_CSV_ROWS = 50_000
const PAGE_SIZE = 500

// Catch new database fields at compile time: exports must include *all* fields.
const columns = Object.keys({
  id: true,
  createdAt: true,
  country: true,
  userId: true,
  userName: true,
  userEmail: true,
  attemptedIdentifier: true,
  method: true,
  channel: true,
  targetUserId: true,
  targetUserName: true,
  targetUserEmail: true,
  event: true,
  result: true,
  reason: true,
  ipAddress: true,
  userAgent: true,
  actorUserId: true,
  actorUserName: true,
  actorUserEmail: true,
} satisfies Record<
  keyof AuthAuditLogModel,
  true
>) as (keyof AuthAuditLogModel)[]

// biome-ignore lint/suspicious/noControlCharactersInRegex: Excel ignores these controls before a formula prefix.
const FORMULA_PREFIX = /^[\s\u0000-\u001f\u007f]*[=+\-@]/u

export function escapeAuthAuditCsvCell(value: unknown): string {
  let text = ""
  if (value instanceof Date) {
    text = value.toISOString()
  } else if (value != null) {
    text = String(value)
  }
  // Excel can execute formulas after ignoring leading whitespace/control chars.
  const safe = FORMULA_PREFIX.test(text) ? `'${text}` : text
  return `"${safe.replaceAll('"', '""')}"`
}

function appendCsv(parts: string[], text: string, size: number): number {
  const nextSize = size + Buffer.byteLength(text, "utf8")
  if (nextSize > MAX_CSV_BYTES) {
    throw new UnrecoverableError(
      "Audit CSV exceeds the 5 MiB email attachment limit",
    )
  }
  parts.push(text)
  return nextSize
}

/** Platform job, deliberately not gated by workspace/blocked-owner policy. */
export async function exportAuthAudit(
  payload: JobExportAuthAudit["data"],
  job: Pick<Job, "progress" | "updateProgress" | "discard">,
): Promise<void> {
  const data = jobExportAuthAuditDataSchema.parse(payload)
  const { requestId, requestedUserId, filters, asOf } = data

  try {
    // The marker is written *before* attempting SMTP. A retry after a stalled
    // worker or ambiguous SMTP response must not send the same attachment again.
    if (
      typeof job.progress === "object" &&
      job.progress !== null &&
      "emailAttempted" in job.progress &&
      job.progress.emailAttempted
    ) {
      throw new UnrecoverableError("Audit export email already attempted")
    }
    if (!(await userService.canExportAuthAudit(requestedUserId))) {
      throw new UnrecoverableError("Audit export permission revoked")
    }

    const parts: string[] = []
    let bytes = 0
    bytes = appendCsv(
      parts,
      `\uFEFF${columns.map(escapeAuthAuditCsvCell).join(",")}\r\n`,
      bytes,
    )
    let rowCount = 0
    let cursor: { createdAt: string; id: string } | undefined

    do {
      const page = await authAuditService.listAuthAuditLogs({
        filters: {
          ...filters,
          from: filters.from ? new Date(filters.from) : undefined,
          to: filters.to ? new Date(filters.to) : undefined,
        },
        asOf: new Date(asOf),
        cursor,
        limit: PAGE_SIZE,
      })
      for (const item of page.items) {
        if (++rowCount > MAX_CSV_ROWS) {
          throw new UnrecoverableError("Audit CSV exceeds the 50,000 row limit")
        }
        bytes = appendCsv(
          parts,
          `${columns.map((column) => escapeAuthAuditCsvCell(item[column])).join(",")}\r\n`,
          bytes,
        )
      }
      if (rowCount === MAX_CSV_ROWS && page.nextCursor) {
        throw new UnrecoverableError("Audit CSV exceeds the 50,000 row limit")
      }
      if (page.nextCursor && page.nextCursor.id === cursor?.id) {
        throw new Error("Audit export pagination did not advance")
      }
      cursor = page.nextCursor
    } while (cursor)

    // Permission and destination must be fresh, not a stale job payload or
    // cached session. Never accept an email address from the enqueue request.
    if (!(await userService.canExportAuthAudit(requestedUserId))) {
      throw new UnrecoverableError("Audit export permission revoked")
    }
    const requester = await userService.findByIdOrFail(requestedUserId)
    if (!requester.email || requester.deactivatedAt) {
      throw new UnrecoverableError("Audit export requester has no active email")
    }

    // Before this point database failures can retry. After this marker, an SMTP
    // timeout may mean the message was delivered; automatic resend is unsafe.
    await job.updateProgress({ emailAttempted: true })
    job.discard()
    await sendAuthAuditExportEmail(
      requester.email,
      Buffer.from(parts.join(""), "utf8"),
      requestId,
    )
    logger.info({ requestId, rowCount, bytes }, "Auth audit CSV emailed")
  } catch (err) {
    logger.error({ err, requestId }, "Auth audit CSV export failed")
    throw err
  }
}
