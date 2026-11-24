import type { MessageDelivery } from "@chatbotx.io/database/partials"
import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  update: vi.fn(),
  broadcast: vi.fn(),
}))

vi.mock("@chatbotx.io/business", () => ({
  messageService: {
    findByIdWithAttachments: mocks.find,
    tryUpdateDelivery: mocks.update,
  },
}))
vi.mock("@chatbotx.io/worker-config", () => ({
  ChatJobAction: { broadcastEvent: "broadcastEvent" },
  chatQueue: { add: mocks.broadcast },
}))
vi.mock("@/lib/log", () => ({ logger: { warn: vi.fn() } }))

import { recordWebchatReceipt } from "@/features/integration-webchat/lib/record-receipt"

const input = {
  id: "4",
  attemptId: "attempt",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  workspaceId: "1",
  conversationId: "2",
  contactInboxId: "3",
  inboxId: "5",
  status: "delivered" as const,
}
const message = () => ({
  messageType: "outgoing",
  type: "message",
  deletedAt: null,
  conversationId: "2",
  contactInboxId: "3",
  contentAttributes: {
    delivery: {
      version: 1,
      channel: "webchat",
      attemptId: "attempt",
      revision: 0,
      status: "queued",
      parts: [] as MessageDelivery["parts"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  },
})

describe("individual webchat receipts", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.find.mockResolvedValue(message())
    mocks.update.mockResolvedValue({ id: "4" })
    mocks.broadcast.mockResolvedValue(undefined)
  })

  test("advances an early receipt with CAS and broadcasts only after success", async () => {
    expect(await recordWebchatReceipt(input)).toBe("ok")
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        expected: { attemptId: "attempt", revision: 0 },
        delivery: expect.objectContaining({ status: "delivered", revision: 1 }),
        conversationId: "2",
        contactInboxId: "3",
        workspaceId: "1",
      }),
    )
    expect(mocks.broadcast).toHaveBeenCalledTimes(1)
  })

  test.each([
    { messageType: "incoming" },
    { conversationId: "other" },
    { contactInboxId: "other" },
    { type: "comment" },
    { deletedAt: new Date() },
  ])("rejects a message outside the eligible guest scope: %o", async (changes) => {
    mocks.find.mockResolvedValue({ ...message(), ...changes })
    expect(await recordWebchatReceipt(input)).toBe("unavailable")
    expect(mocks.update).not.toHaveBeenCalled()
  })

  test("does not regress an already read message", async () => {
    const found = message()
    found.contentAttributes.delivery.status = "read"
    mocks.find.mockResolvedValue(found)
    expect(await recordWebchatReceipt(input)).toBe("ok")
    expect(mocks.update).not.toHaveBeenCalled()
  })

  test("re-reads after a CAS conflict and never broadcasts a failed update", async () => {
    mocks.update.mockResolvedValue(null)
    expect(await recordWebchatReceipt(input)).toBe("conflict")
    expect(mocks.find).toHaveBeenCalledTimes(4)
    expect(mocks.broadcast).not.toHaveBeenCalled()
  })

  test.each([
    "queued",
    "failed",
    "unknown",
    "read",
  ])("rejects a delayed receipt after the message has moved to a different %s attempt", async (status) => {
    const found = message()
    found.contentAttributes.delivery.attemptId = "new-attempt"
    found.contentAttributes.delivery.status = status
    mocks.find.mockResolvedValue(found)
    expect(await recordWebchatReceipt(input)).toBe("unavailable")
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.broadcast).not.toHaveBeenCalled()
  })

  test("stops after a CAS race replaces the observed attempt", async () => {
    const newer = message()
    newer.contentAttributes.delivery.attemptId = "new-attempt"
    newer.contentAttributes.delivery.revision = 1
    mocks.find.mockResolvedValueOnce(message()).mockResolvedValueOnce(newer)
    mocks.update.mockResolvedValue(null)
    expect(await recordWebchatReceipt(input)).toBe("unavailable")
    expect(mocks.find).toHaveBeenCalledTimes(2)
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.broadcast).not.toHaveBeenCalled()
  })

  test("retries a CAS race within the same observed attempt", async () => {
    const newer = message()
    newer.contentAttributes.delivery.revision = 1
    mocks.find.mockResolvedValueOnce(message()).mockResolvedValueOnce(newer)
    mocks.update.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "4" })
    expect(await recordWebchatReceipt(input)).toBe("ok")
    expect(mocks.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        expected: { attemptId: "attempt", revision: 1 },
      }),
    )
    expect(mocks.broadcast).toHaveBeenCalledTimes(1)
  })

  test("does not rewrite older or uncorrelated parts or broadcast provider data", async () => {
    const found = message()
    found.contentAttributes.delivery.status = "unknown"
    found.contentAttributes.delivery.parts = [
      {
        id: "current",
        status: "unknown",
        attemptId: "attempt",
        providerMessageId: "sensitive-current-provider-id",
        error: {
          source: "provider",
          provider: "webchat",
          message: "private-current",
        },
      },
      {
        id: "old",
        status: "failed",
        attemptId: "old-attempt",
        providerMessageId: "sensitive-old-provider-id",
        error: {
          source: "provider",
          provider: "webchat",
          message: "private-old",
        },
      },
      { id: "uncorrelated", status: "unknown" },
    ]
    mocks.find.mockResolvedValue(found)
    expect(await recordWebchatReceipt(input)).toBe("ok")
    const delivery = mocks.update.mock.calls[0]?.[0].delivery
    expect(delivery.parts[0].status).toBe("delivered")
    expect(delivery.parts[1].status).toBe("failed")
    expect(delivery.parts[2].status).toBe("unknown")
    const event = mocks.broadcast.mock.calls[0]?.[1].data.event
    const serialized = JSON.stringify(event)
    expect(serialized).not.toContain("sensitive-")
    expect(serialized).not.toContain("private-")
    expect(event.data.delivery.parts).toEqual([
      expect.objectContaining({ id: "current", status: "delivered" }),
      { id: "old", status: "failed" },
      { id: "uncorrelated", status: "unknown" },
    ])
  })
})
