// @vitest-environment node

import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  handoff: vi.fn(),
  emit: vi.fn(),
  transferred: vi.fn(),
}))

vi.mock("@chatbotx.io/business", () => ({
  conversationService: { requestHumanHandoff: mocks.handoff },
}))
vi.mock("@chatbotx.io/event-bus", () => ({ emit: mocks.emit }))
vi.mock("@chatbotx.io/events", () => ({
  emitConversationTransferredToHuman: mocks.transferred,
}))
vi.mock("@chatbotx.io/logger", () => ({
  default: { error: vi.fn() },
}))

const { HandoffExecutorService } = await import(
  "../src/trigger/services/handoff-executor.service"
)
const request = {
  contactId: "contact-1",
  conversationId: "conv-1",
  reason: "needs_human",
  source: "ai_system_tool" as const,
  workspaceId: "ws-1",
}

describe("HandoffExecutorService", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.handoff.mockResolvedValue(true)
    mocks.transferred.mockResolvedValue(undefined)
  })

  test("uses the scoped business transition and publishes its human handoff", async () => {
    await new HandoffExecutorService().execute(request)
    expect(mocks.handoff).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      contactId: "contact-1",
    })
    expect(mocks.transferred).toHaveBeenCalledWith(
      "ws-1",
      "contact-1",
      "conv-1",
    )
    expect(mocks.emit).toHaveBeenCalledWith(
      "analytics:dashboard",
      expect.objectContaining({
        conversationId: "conv-1",
        eventType: "conversation:transferred_to_human",
        workspaceId: "ws-1",
      }),
    )
  })

  test("does not publish a duplicate or mismatched handoff", async () => {
    mocks.handoff.mockResolvedValue(false)
    await new HandoffExecutorService().execute(request)
    expect(mocks.transferred).not.toHaveBeenCalled()
    expect(mocks.emit).not.toHaveBeenCalled()
  })

  test("propagates persistence failures for retry", async () => {
    mocks.handoff.mockRejectedValue(new Error("database unavailable"))
    await expect(new HandoffExecutorService().execute(request)).rejects.toThrow(
      "database unavailable",
    )
    expect(mocks.transferred).not.toHaveBeenCalled()
  })

  test("awaits and reports analytics publication failure instead of leaving a rejected promise unhandled", async () => {
    mocks.emit.mockRejectedValueOnce(new Error("analytics unavailable"))
    await expect(new HandoffExecutorService().execute(request)).rejects.toThrow(
      "analytics unavailable",
    )
  })
})
