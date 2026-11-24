import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  findContact: vi.fn(),
  findConversation: vi.fn(),
  identify: vi.fn(),
  markRead: vi.fn(),
  emit: vi.fn(),
  findMessages: vi.fn(),
  cas: vi.fn(),
  enqueue: vi.fn(),
  broadcast: vi.fn(),
}))

vi.mock("@chatbotx.io/business", () => ({
  contactInboxService: { findByUncached: mocks.findContact },
  conversationService: {
    findDMByContact: mocks.findConversation,
    markReadByContact: mocks.markRead,
  },
  messageService: { tryUpdateDelivery: mocks.cas },
}))
vi.mock("@chatbotx.io/database/repositories", () => ({
  createMessageRepository: vi.fn().mockResolvedValue({
    findByDeliveryProviderId: mocks.findMessages,
  }),
}))
vi.mock("@chatbotx.io/event-bus", () => ({ emit: mocks.emit }))
vi.mock("@chatbotx.io/worker-config", () => ({
  integrationQueue: { add: mocks.enqueue },
}))
vi.mock("../src/services/integrations", () => ({
  integrationService: {
    identifyInboxAndIntegrationAuthFromIdentifier: mocks.identify,
  },
}))
vi.mock("../src/lib/message-delivery-realtime", () => ({
  broadcastMessageDeliveryUpdated: mocks.broadcast,
}))
vi.mock("../src/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}))

const { contactMarkAsRead } = await import(
  "../src/integration/handlers/conversation"
)

const receipt = {
  integrationType: "instagram",
  integrationIdentifier: "account",
  sourceConversationId: "sender",
  payload: {
    object: "instagram",
    entry: [
      {
        id: "account",
        messaging: [{ sender: { id: "sender" }, read: { mid: "mid-2" } }],
      },
    ],
  },
} as const

const delivery = {
  version: 1,
  channel: "instagram",
  attemptId: "attempt",
  revision: 3,
  status: "sent",
  parts: [
    {
      id: "part-1",
      status: "accepted",
      providerMessageId: "mid-1",
      attemptId: "attempt",
    },
    {
      id: "part-2",
      status: "accepted",
      providerMessageId: "mid-2",
      attemptId: "attempt",
    },
  ],
  updatedAt: "2026-01-01T00:00:00.000Z",
}

describe("Instagram individual read receipts", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.identify.mockResolvedValue({
      inbox: { id: "inbox", workspaceId: "ws", channel: "instagram" },
    })
    mocks.findContact.mockResolvedValue({
      id: "ci",
      contactId: "contact",
      channel: "instagram",
    })
    mocks.findConversation.mockResolvedValue({
      id: "conversation",
      workspaceId: "ws",
    })
    mocks.markRead.mockResolvedValue(undefined)
    mocks.emit.mockResolvedValue(undefined)
    mocks.enqueue.mockResolvedValue(undefined)
    mocks.cas.mockResolvedValue({ id: "message" })
    mocks.findMessages.mockResolvedValue([
      {
        id: "message",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        contentAttributes: { delivery },
      },
    ])
  })

  test("preserves conversation read and schedules bounded retries", async () => {
    await contactMarkAsRead(receipt)
    expect(mocks.markRead).toHaveBeenCalledOnce()
    expect(mocks.emit).toHaveBeenCalledOnce()
    expect(mocks.enqueue).toHaveBeenCalledWith(
      "contactMarkAsRead",
      expect.objectContaining({
        data: expect.objectContaining({ instagramReceiptOnly: true }),
      }),
      expect.objectContaining({ attempts: 10, removeOnFail: false }),
    )
    expect(mocks.cas).not.toHaveBeenCalled()
  })

  test("updates only the matching part with scoped CAS before realtime", async () => {
    await contactMarkAsRead({ ...receipt, instagramReceiptOnly: true })
    expect(mocks.findMessages).toHaveBeenCalledWith({
      workspaceId: "ws",
      conversationId: "conversation",
      contactInboxId: "ci",
      channel: "instagram",
      providerMessageId: "mid-2",
    })
    expect(mocks.cas).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws",
        conversationId: "conversation",
        contactInboxId: "ci",
        expected: { attemptId: "attempt", revision: 3 },
        delivery: expect.objectContaining({
          status: "sent",
          revision: 4,
          parts: [
            expect.objectContaining({ id: "part-1", status: "accepted" }),
            expect.objectContaining({ id: "part-2", status: "read" }),
          ],
        }),
      }),
    )
    expect(mocks.broadcast).toHaveBeenCalledOnce()
    expect(mocks.markRead).not.toHaveBeenCalled()
  })

  test("retries unmatched or unfinished receipts without broadcasting", async () => {
    mocks.findMessages.mockResolvedValueOnce([])
    await expect(
      contactMarkAsRead({ ...receipt, instagramReceiptOnly: true }),
    ).rejects.toThrow()
    mocks.findMessages.mockResolvedValueOnce([
      {
        id: "message",
        contentAttributes: { delivery: { ...delivery, status: "sending" } },
      },
    ])
    await expect(
      contactMarkAsRead({ ...receipt, instagramReceiptOnly: true }),
    ).rejects.toThrow()
    expect(mocks.cas).not.toHaveBeenCalled()
    expect(mocks.broadcast).not.toHaveBeenCalled()
  })

  test("rejects earlier attempts and retries CAS conflicts", async () => {
    mocks.findMessages.mockResolvedValueOnce([
      {
        id: "message",
        contentAttributes: {
          delivery: { ...delivery, attemptId: "new-attempt" },
        },
      },
    ])
    await expect(
      contactMarkAsRead({ ...receipt, instagramReceiptOnly: true }),
    ).rejects.toThrow()
    mocks.cas.mockResolvedValueOnce(null)
    await expect(
      contactMarkAsRead({ ...receipt, instagramReceiptOnly: true }),
    ).rejects.toThrow()
    expect(mocks.broadcast).not.toHaveBeenCalled()
  })

  test("duplicate read is idempotent", async () => {
    mocks.findMessages.mockResolvedValueOnce([
      {
        id: "message",
        contentAttributes: {
          delivery: {
            ...delivery,
            parts: [
              delivery.parts[0],
              { ...delivery.parts[1], status: "read" },
            ],
          },
        },
      },
    ])
    await contactMarkAsRead({ ...receipt, instagramReceiptOnly: true })
    expect(mocks.cas).not.toHaveBeenCalled()
    expect(mocks.broadcast).not.toHaveBeenCalled()
  })

  test("does not correlate watermark-only, wrong sender or another channel", async () => {
    await contactMarkAsRead({
      ...receipt,
      payload: {
        object: "instagram",
        entry: [
          {
            id: "account",
            messaging: [{ sender: { id: "sender" }, read: { watermark: 42 } }],
          },
        ],
      },
    })
    await contactMarkAsRead({
      ...receipt,
      payload: {
        object: "instagram",
        entry: [
          {
            id: "account",
            messaging: [{ sender: { id: "other" }, read: { mid: "mid-2" } }],
          },
        ],
      },
    })
    await contactMarkAsRead({ ...receipt, integrationType: "messenger" })
    expect(mocks.enqueue).not.toHaveBeenCalled()
    expect(mocks.cas).not.toHaveBeenCalled()
    expect(mocks.markRead).toHaveBeenCalledTimes(3)
  })

  test("does not update an ambiguous provider ID match", async () => {
    mocks.findMessages.mockResolvedValueOnce([
      { id: "one", contentAttributes: { delivery } },
      { id: "two", contentAttributes: { delivery } },
    ])
    await expect(
      contactMarkAsRead({ ...receipt, instagramReceiptOnly: true }),
    ).rejects.toThrow("no unique delivery match")
    expect(mocks.cas).not.toHaveBeenCalled()
    expect(mocks.broadcast).not.toHaveBeenCalled()
  })
})
