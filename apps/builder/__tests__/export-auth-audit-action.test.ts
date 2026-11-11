import { beforeEach, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  allowed: vi.fn(),
  enqueue: vi.fn(),
}))

vi.mock("@/lib/safe-action", () => {
  const chain: Record<string, unknown> = {}
  chain.inputSchema = () => chain
  chain.action = (handler: unknown) => handler
  return { authActionClient: chain }
})
vi.mock("@chatbotx.io/business", () => ({
  userService: { canExportAuthAudit: mocks.allowed },
}))
vi.mock("@chatbotx.io/worker-config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@chatbotx.io/worker-config")>()),
  defaultQueue: { add: mocks.enqueue },
}))
vi.mock("@chatbotx.io/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@chatbotx.io/utils")>()),
  createId: () => "1001",
}))

const { exportAuthAuditAction } = await import(
  "../src/features/auth-audit/actions/export-auth-audit.action"
)
const handler = exportAuthAuditAction as unknown as (args: {
  ctx: { user: { id: string } }
  parsedInput: { filters: Record<string, string>; asOf?: string }
}) => Promise<{ requestId: string }>

beforeEach(() => {
  mocks.allowed.mockReset()
  mocks.enqueue.mockReset()
})

test("rejects a non-exporter without enqueuing", async () => {
  mocks.allowed.mockResolvedValue(false)
  await expect(
    handler({ ctx: { user: { id: "11" } }, parsedInput: { filters: {} } }),
  ).rejects.toThrow("Unauthorized")
  expect(mocks.enqueue).not.toHaveBeenCalled()
})

test("enqueues validated applied filters, server-generated asOf and requester, never a destination email", async () => {
  mocks.allowed.mockResolvedValue(true)
  const result = await handler({
    ctx: { user: { id: "11" } },
    parsedInput: {
      filters: { country: "ar", user: "Muñoz" },
      asOf: "2026-11-09T00:00:00.000Z",
    },
  })

  expect(result).toEqual({ requestId: "1001" })
  expect(mocks.allowed).toHaveBeenCalledWith("11")
  expect(mocks.enqueue).toHaveBeenCalledWith(
    "exportAuthAudit",
    {
      type: "exportAuthAudit",
      data: {
        requestedUserId: "11",
        requestId: "1001",
        asOf: "2026-11-09T00:00:00.000Z",
        filters: { country: "ar", user: "Muñoz" },
      },
    },
    { jobId: "auth-audit-export-1001" },
  )
  expect(mocks.enqueue.mock.calls[0][2].jobId).not.toContain(":")
})

test("fails rather than acknowledge a queue error", async () => {
  mocks.allowed.mockResolvedValue(true)
  mocks.enqueue.mockRejectedValue(new Error("queue down"))
  await expect(
    handler({ ctx: { user: { id: "11" } }, parsedInput: { filters: {} } }),
  ).rejects.toThrow("queue down")
})

test("rejects a forged email address in the export filter payload", async () => {
  mocks.allowed.mockResolvedValue(true)
  await expect(
    handler({
      ctx: { user: { id: "11" } },
      parsedInput: { filters: { email: "attacker@example.com" } },
    }),
  ).rejects.toThrow()
  expect(mocks.enqueue).not.toHaveBeenCalled()
})

test("rejects a forged future consultation timestamp", async () => {
  mocks.allowed.mockResolvedValue(true)
  await expect(
    handler({
      ctx: { user: { id: "11" } },
      parsedInput: { filters: {}, asOf: "2999-01-01T00:00:00.000Z" },
    }),
  ).rejects.toThrow("Invalid audit export snapshot")
  expect(mocks.enqueue).not.toHaveBeenCalled()
})
