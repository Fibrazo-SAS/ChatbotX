import type { AuthAuditLogModel } from "@chatbotx.io/database/types"
import type { Job } from "bullmq"
import { beforeEach, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  allowed: vi.fn(),
  list: vi.fn(),
  requester: vi.fn(),
  send: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}))
vi.mock("@chatbotx.io/business", () => ({
  authAuditService: { listAuthAuditLogs: mocks.list },
  userService: {
    canExportAuthAudit: mocks.allowed,
    findByIdOrFail: mocks.requester,
  },
}))
vi.mock("@chatbotx.io/mail", () => ({ sendAuthAuditExportEmail: mocks.send }))
vi.mock("../src/lib/logger", () => ({
  logger: { error: mocks.error, info: mocks.info },
}))

const { escapeAuthAuditCsvCell, exportAuthAudit } = await import(
  "../src/default/handlers/export-auth-audit"
)

const payload = {
  requestedUserId: "17",
  requestId: "105",
  asOf: "2026-11-10T00:00:00.000Z",
  filters: { country: "co" as const },
}

const row: AuthAuditLogModel = {
  id: "1",
  createdAt: new Date("2026-11-09T23:00:00.000Z"),
  country: "co",
  userId: null,
  userName: "Muñoz 東京",
  userEmail: "user@example.com",
  attemptedIdentifier: "=1+1",
  method: "email",
  channel: null,
  targetUserId: null,
  targetUserName: null,
  targetUserEmail: null,
  event: "sign_in_rejected",
  result: "rejected",
  reason: "No match, try again",
  ipAddress: "127.0.0.1",
  userAgent: 'Browser "testing"',
  actorUserId: null,
  actorUserName: null,
  actorUserEmail: null,
}

function makeJob(progress: Job["progress"] = 0) {
  const job = {
    progress,
    updateProgress: vi.fn((value: Job["progress"]) => {
      job.progress = value
      return Promise.resolve()
    }),
    discard: vi.fn(),
  }
  return job
}

beforeEach(() => {
  mocks.allowed.mockReset().mockResolvedValue(true)
  mocks.list.mockReset().mockResolvedValue({ items: [row] })
  mocks.requester
    .mockReset()
    .mockResolvedValue({ email: "requester@example.com", deactivatedAt: null })
  mocks.send.mockReset()
  mocks.error.mockReset()
  mocks.info.mockReset()
})

test("exports all fields, UTF-8 and escaped formula cells to the fresh account email", async () => {
  const job = makeJob()
  await exportAuthAudit(payload, job)

  expect(mocks.list).toHaveBeenCalledWith({
    filters: { country: "co", from: undefined, to: undefined },
    asOf: new Date(payload.asOf),
    cursor: undefined,
    limit: 500,
  })
  expect(mocks.send).toHaveBeenCalledTimes(1)
  const [email, attachment, requestId] = mocks.send.mock.calls[0]
  expect(email).toBe("requester@example.com")
  expect(requestId).toBe("105")
  expect(attachment.toString("utf8")).toContain("Muñoz 東京")
  expect(attachment.toString("utf8")).toContain('"\'=1+1"')
  expect(attachment.toString("utf8")).toContain('"Browser ""testing"""')
  for (const field of Object.keys(row)) {
    expect(attachment.toString("utf8")).toContain(`"${field}"`)
  }
  expect(job.updateProgress).toHaveBeenCalledWith({ emailAttempted: true })
  expect(job.discard).toHaveBeenCalledTimes(1)
})

test("paginates through every matching record", async () => {
  mocks.list
    .mockResolvedValueOnce({
      items: [row],
      nextCursor: { createdAt: "2026-11-09T23:00:00.000000Z", id: "1" },
    })
    .mockResolvedValueOnce({ items: [{ ...row, id: "0" }] })
  await exportAuthAudit(payload, makeJob())
  expect(mocks.list).toHaveBeenCalledTimes(2)
  expect(
    mocks.send.mock.calls[0][1].toString("utf8").match(/Muñoz/g),
  ).toHaveLength(2)
})

test("revocation after paging prevents sending", async () => {
  mocks.allowed.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
  await expect(exportAuthAudit(payload, makeJob())).rejects.toThrow(
    "permission revoked",
  )
  expect(mocks.send).not.toHaveBeenCalled()
})

test("read failures remain retryable and never attempt SMTP", async () => {
  const job = makeJob()
  mocks.list.mockRejectedValueOnce(new Error("database unavailable"))
  await expect(exportAuthAudit(payload, job)).rejects.toThrow(
    "database unavailable",
  )
  expect(job.updateProgress).not.toHaveBeenCalled()
  expect(job.discard).not.toHaveBeenCalled()
  expect(mocks.send).not.toHaveBeenCalled()
})

test("oversize rows fail without sending a partial CSV", async () => {
  mocks.list.mockResolvedValue({
    items: [{ ...row, reason: "é".repeat(3_000_000) }],
  })
  await expect(exportAuthAudit(payload, makeJob())).rejects.toThrow("5 MiB")
  expect(mocks.send).not.toHaveBeenCalled()
})

test("a retried job with an SMTP attempt marker never sends twice", async () => {
  await expect(
    exportAuthAudit(payload, makeJob({ emailAttempted: true })),
  ).rejects.toThrow("already attempted")
  expect(mocks.send).not.toHaveBeenCalled()
})

test("SMTP errors fail visibly and never retry a send after the marker", async () => {
  const job = makeJob()
  mocks.send.mockRejectedValueOnce(new Error("SMTP timeout"))
  await expect(exportAuthAudit(payload, job)).rejects.toThrow("SMTP timeout")
  expect(mocks.error).toHaveBeenCalledWith(
    expect.objectContaining({ requestId: "105" }),
    expect.stringContaining("failed"),
  )
  await expect(exportAuthAudit(payload, job)).rejects.toThrow(
    "already attempted",
  )
  expect(mocks.send).toHaveBeenCalledTimes(1)
})

test("escapes formulas even after leading whitespace", () => {
  expect(escapeAuthAuditCsvCell(" \t+SUM(1)")).toBe('"\' \t+SUM(1)"')
})
