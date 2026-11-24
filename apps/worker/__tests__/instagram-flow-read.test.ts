import type { MessageDelivery } from "@chatbotx.io/database/partials"
import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  sendFlow: vi.fn(),
  resolveContext: vi.fn(),
  identify: vi.fn(),
  findContact: vi.fn(),
  findConversation: vi.fn(),
  markRead: vi.fn(),
  recordSent: vi.fn(),
  emit: vi.fn(),
  enqueue: vi.fn(),
  broadcast: vi.fn(),
  updateSourceId: vi.fn(),
  findByDeliveryProviderId: vi.fn(),
  updateDelivery: vi.fn(),
  tryUpdateDelivery: vi.fn(),
}))

vi.mock("@chatbotx.io/business", () => ({
  contactInboxService: {
    findByUncached: mocks.findContact,
    recordOutboundMessageSent: mocks.recordSent,
  },
  contactService: { unblockIfBlocked: vi.fn() },
  conversationService: {
    findDMByContact: mocks.findConversation,
    markReadByContact: mocks.markRead,
  },
  messageService: {
    updateDelivery: mocks.updateDelivery,
    tryUpdateDelivery: mocks.tryUpdateDelivery,
  },
}))
vi.mock("@chatbotx.io/database/client", () => ({ db: {}, eq: vi.fn() }))
vi.mock("@chatbotx.io/database/schema", () => ({ whatsappFlowModel: {} }))
vi.mock("@chatbotx.io/database/repositories", () => ({
  createMessageRepository: vi.fn().mockResolvedValue({
    updateSourceId: mocks.updateSourceId,
    findByDeliveryProviderId: mocks.findByDeliveryProviderId,
  }),
}))
vi.mock("@chatbotx.io/event-bus", () => ({ emit: mocks.emit }))
vi.mock("@chatbotx.io/worker-config", () => ({
  integrationQueue: { add: mocks.enqueue },
  chatQueue: { add: vi.fn() },
  ChatJobAction: { broadcastEvent: "broadcastEvent" },
}))
vi.mock("../src/services/integrations", () => ({
  resolveIntegrationContextFromContactInbox: mocks.resolveContext,
  integrationService: {
    identifyInboxAndIntegrationAuthFromIdentifier: mocks.identify,
  },
}))
vi.mock("../src/lib/message-delivery-realtime", () => ({
  broadcastMessageDeliveryUpdated: mocks.broadcast,
}))
vi.mock("../src/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

const { sendFlowStepToChannel } = await import(
  "../src/chat/handlers/send-message"
)
const { contactMarkAsRead } = await import(
  "../src/integration/handlers/conversation"
)

const createdAt = new Date("2026-01-01T00:00:00.000Z")
const conversation = {
  id: "conversation",
  workspaceId: "ws",
  contactId: "contact",
}
const contactInbox = {
  id: "ci",
  inboxId: "inbox",
  contactId: "contact",
  channel: "instagram",
}

function receipt(mid: string) {
  return {
    integrationType: "instagram",
    integrationIdentifier: "account",
    sourceConversationId: "sender",
    payload: {
      object: "instagram",
      entry: [
        {
          id: "account",
          messaging: [{ sender: { id: "sender" }, read: { mid } }],
        },
      ],
    },
  }
}

describe("completed Instagram flow send to individual receipt", () => {
  let stored: MessageDelivery

  beforeEach(() => {
    vi.clearAllMocks()
    stored = {
      version: 1,
      channel: "instagram",
      attemptId: "current-attempt",
      revision: 0,
      status: "queued",
      parts: [],
      updatedAt: createdAt.toISOString(),
    }
    mocks.resolveContext.mockResolvedValue({
      ctx: {},
      integration: { runChannelHandler: mocks.sendFlow },
    })
    mocks.sendFlow.mockResolvedValue({ messageIds: ["mid-1", "mid-2"] })
    mocks.identify.mockResolvedValue({
      inbox: { id: "inbox", workspaceId: "ws", channel: "instagram" },
    })
    mocks.findContact.mockResolvedValue(contactInbox)
    mocks.findConversation.mockResolvedValue(conversation)
    mocks.updateDelivery.mockImplementation((input) => {
      expect(input.expected).toEqual({
        attemptId: stored.attemptId,
        revision: stored.revision,
      })
      stored = input.delivery
      return { id: "message" }
    })
    mocks.tryUpdateDelivery.mockImplementation((input) => {
      if (
        input.expected.attemptId !== stored.attemptId ||
        input.expected.revision !== stored.revision
      ) {
        return null
      }
      stored = input.delivery
      return { id: "message" }
    })
    mocks.findByDeliveryProviderId.mockImplementation((input) => {
      if (
        input.workspaceId !== "ws" ||
        input.conversationId !== "conversation" ||
        input.contactInboxId !== "ci" ||
        input.channel !== "instagram" ||
        !stored.parts.some(
          (part) => part.providerMessageId === input.providerMessageId,
        )
      ) {
        return []
      }
      return [
        { id: "message", createdAt, contentAttributes: { delivery: stored } },
      ]
    })
  })

  async function send(delivery: MessageDelivery) {
    return await sendFlowStepToChannel({
      conversation: conversation as never,
      contactInbox: contactInbox as never,
      flowId: "flow",
      step: { stepType: "sendText", text: "hello" } as never,
      messageId: "message",
      messageCreatedAt: createdAt,
      delivery,
    })
  }

  test("persists flow provider IDs with the current attempt and applies a read receipt", async () => {
    await send(stored)
    expect(stored.parts).toEqual([
      expect.objectContaining({
        id: "part-1",
        providerMessageId: "mid-1",
        attemptId: "current-attempt",
        status: "accepted",
      }),
      expect.objectContaining({
        id: "part-2",
        providerMessageId: "mid-2",
        attemptId: "current-attempt",
        status: "accepted",
      }),
    ])
    expect(stored.status).toBe("sent")

    await contactMarkAsRead(receipt("mid-2"))
    expect(mocks.markRead).toHaveBeenCalledOnce()
    const receiptJob = mocks.enqueue.mock.calls[0]?.[1]
    expect(receiptJob?.data.instagramReceiptOnly).toBe(true)
    await contactMarkAsRead(receiptJob.data)

    expect(mocks.findByDeliveryProviderId).toHaveBeenCalledWith({
      workspaceId: "ws",
      conversationId: "conversation",
      contactInboxId: "ci",
      channel: "instagram",
      providerMessageId: "mid-2",
    })
    expect(stored.revision).toBe(2)
    expect(stored.status).toBe("sent")
    expect(stored.parts[0]?.status).toBe("accepted")
    expect(stored.parts[1]?.status).toBe("read")
    expect(mocks.tryUpdateDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        expected: { attemptId: "current-attempt", revision: 1 },
      }),
    )
    expect(mocks.broadcast).toHaveBeenCalledTimes(2)
    await contactMarkAsRead(receiptJob.data)
    expect(mocks.broadcast).toHaveBeenCalledTimes(2)
  })

  test("does not reattribute a part from an earlier attempt", async () => {
    stored = {
      ...stored,
      parts: [
        {
          id: "part-1",
          status: "accepted",
          providerMessageId: "old-mid",
          attemptId: "old-attempt",
        },
      ],
    }
    await send(stored)
    expect(stored.parts[0]).toEqual(
      expect.objectContaining({
        providerMessageId: "old-mid",
        attemptId: "old-attempt",
      }),
    )
    mocks.broadcast.mockClear()
    await expect(
      contactMarkAsRead({ ...receipt("old-mid"), instagramReceiptOnly: true }),
    ).rejects.toThrow("does not identify the current attempt")
    expect(stored.parts[0]?.status).toBe("accepted")
    expect(mocks.tryUpdateDelivery).not.toHaveBeenCalled()
    expect(mocks.broadcast).not.toHaveBeenCalled()
  })
})
