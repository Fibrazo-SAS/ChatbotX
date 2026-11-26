import { beforeEach, describe, expect, test, vi } from "vitest"

const endDuePostponements = vi.fn()
const runExclusive = vi.fn((input: { fn: () => unknown }) => input.fn())
const info = vi.fn()

vi.mock("@chatbotx.io/business", () => ({
  conversationService: {
    endDuePostponements,
  },
}))

vi.mock("@chatbotx.io/redis", () => ({
  distributedLock: {
    runExclusive,
  },
}))

vi.mock("../src/lib/logger", () => ({
  logger: {
    info,
  },
}))

const { scanPostponedConversations } = await import(
  "../src/schedule/handlers/scan-postponed-conversations"
)

describe("scanPostponedConversations", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    endDuePostponements.mockResolvedValue({ processed: 2 })
  })

  test("runs the scan behind a distributed lock", async () => {
    await expect(scanPostponedConversations()).resolves.toEqual({
      processed: 2,
    })

    expect(runExclusive).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "schedule:scan-postponed-conversations",
        timeoutInSeconds: 55,
      }),
    )
    expect(endDuePostponements).toHaveBeenCalledWith()
  })

  test("does not log when no postpone was due", async () => {
    endDuePostponements.mockResolvedValue({ processed: 0 })
    await expect(scanPostponedConversations()).resolves.toEqual({
      processed: 0,
    })
    expect(info).not.toHaveBeenCalled()
  })

  test("propagates scan failures so BullMQ can retry", async () => {
    endDuePostponements.mockRejectedValue(new Error("database offline"))
    await expect(scanPostponedConversations()).rejects.toThrow(
      "database offline",
    )
  })
})
