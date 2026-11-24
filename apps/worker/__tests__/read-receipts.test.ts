import { beforeEach, describe, expect, test, vi } from "vitest"

const {
  mockBuildContext,
  mockCreateMessageRepository,
  mockEmit,
  mockFindConversation,
  mockFindContactInbox,
  mockIdentifyIntegration,
  mockLoggerWarn,
  mockMarkReadByContact,
  mockRunChannelHandler,
  mockFindMessageBySourceId,
  mockFindMessageById,
  mockTryUpdateDelivery,
  mockChatQueueAdd,
} = vi.hoisted(() => ({
  mockBuildContext: vi.fn().mockResolvedValue({ workspaceId: "ws-1" }),
  mockCreateMessageRepository: vi.fn().mockResolvedValue({
    findBySourceId: vi.fn().mockResolvedValue(null),
  }),
  mockEmit: vi.fn().mockResolvedValue(undefined),
  mockFindConversation: vi.fn(),
  mockFindContactInbox: vi.fn(),
  mockIdentifyIntegration: vi.fn(),
  mockLoggerWarn: vi.fn(),
  mockMarkReadByContact: vi.fn().mockResolvedValue(undefined),
  mockRunChannelHandler: vi.fn(),
  mockFindMessageBySourceId: vi.fn().mockResolvedValue(null),
  mockFindMessageById: vi.fn().mockResolvedValue(null),
  mockTryUpdateDelivery: vi.fn().mockResolvedValue({ id: "message-1" }),
  mockChatQueueAdd: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("@chatbotx.io/business", () => ({
  buildContext: mockBuildContext,
  contactInboxService: {
    findByUncached: mockFindContactInbox,
  },
  conversationService: {
    findDMByContact: mockFindConversation,
    markReadByContact: mockMarkReadByContact,
  },
  messageService: { tryUpdateDelivery: mockTryUpdateDelivery },
}))

vi.mock("@chatbotx.io/database/client", () => ({
  db: {
    query: {
      contactInboxModel: { findFirst: mockFindContactInbox },
    },
  },
}))

vi.mock("@chatbotx.io/database/repositories", () => ({
  createMessageRepository: mockCreateMessageRepository,
  getSafeSinceTime: vi.fn((date: Date | null) => date ?? new Date(0)),
}))

vi.mock("@chatbotx.io/event-bus", () => ({
  emit: mockEmit,
}))

vi.mock("@chatbotx.io/sdk", () => ({
  SdkException: class SdkException extends Error {},
  // Mirror of the real pure helper — the module is fully mocked here.
  resolveWithSourceUserIdFallback: async <T>(
    identity: { sourceId: string; sourceUserId?: string | null },
    lookup: (
      where: { sourceId: string } | { sourceUserId: string },
    ) => Promise<T | undefined>,
  ): Promise<T | undefined> => {
    const bySourceId = await lookup({ sourceId: identity.sourceId })
    if (bySourceId || !identity.sourceUserId) {
      return bySourceId
    }
    return await lookup({ sourceUserId: identity.sourceUserId })
  },
}))

vi.mock("@chatbotx.io/flow-config", () => ({
  messageEventTypeSchema: {
    enum: {
      "message:delivered": "message:delivered",
      "message:failed": "message:failed",
      "message:received": "message:received",
      "message:seen": "message:seen",
    },
  },
  UPDATE_STATUS_PAYLOAD_TYPE: "update_status",
}))

vi.mock("@chatbotx.io/worker-config", () => ({
  IntegrationJobAction: { messageStatus: "messageStatus" },
  ChatJobAction: { broadcastEvent: "broadcastEvent" },
  chatQueue: { add: mockChatQueueAdd },
}))

vi.mock("../src/lib/logger", () => ({
  logger: {
    error: vi.fn(),
    warn: mockLoggerWarn,
    info: vi.fn(),
    debug: vi.fn(),
  },
}))

vi.mock("../src/services/integrations", () => ({
  allIntegrations: {
    api: { runChannelHandler: mockRunChannelHandler },
    messenger: { runChannelHandler: mockRunChannelHandler },
    whatsapp: { runChannelHandler: mockRunChannelHandler },
  },
  integrationService: {
    identifyInboxAndIntegrationAuthFromIdentifier: mockIdentifyIntegration,
  },
}))

vi.mock("../src/integration/handlers/flow", () => ({
  runFlowPostback: vi.fn(),
}))

const { contactMarkAsRead } = await import(
  "../src/integration/handlers/conversation"
)
const { handleMessageStatus } = await import(
  "../src/integration/handlers/message-status"
)

const contactInbox = {
  id: "ci-1",
  contactId: "contact-1",
  inboxId: "inbox-1",
  sourceId: "source-contact-1",
  lastMessageAt: null,
  conversation: {
    id: "conv-1",
    workspaceId: "ws-1",
  },
  contact: {
    id: "contact-1",
  },
}

type MarkReadByContactProps = {
  workspaceId: string
  conversationId: string
  contactInboxId: string
  contactId: string
  seenAt: Date
}

const firstMarkReadByContactProps = (): MarkReadByContactProps => {
  const props = mockMarkReadByContact.mock.calls[0]?.[0] as
    | MarkReadByContactProps
    | undefined
  if (!props) {
    throw new Error("Expected markReadByContact to be called")
  }
  return props
}

describe("read receipt timestamp handling", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockCreateMessageRepository.mockResolvedValue({
      findBySourceId: mockFindMessageBySourceId,
      findById: mockFindMessageById,
    })
    mockIdentifyIntegration.mockResolvedValue({
      inbox: {
        id: "inbox-1",
        workspaceId: "ws-1",
        channel: "whatsapp",
      },
      integrationRow: { id: "integration-1" },
    })
    mockFindContactInbox.mockResolvedValue(contactInbox)
    mockFindConversation.mockResolvedValue(contactInbox.conversation)
    mockRunChannelHandler.mockResolvedValue({
      contact: { sourceId: "source-contact-1" },
    })
  })

  test("contactMarkAsRead uses Zalo top-level millisecond timestamp string", async () => {
    const seenAt = new Date(1_700_000_000_123)

    await contactMarkAsRead({
      integrationType: "zalo",
      integrationIdentifier: "oa-1",
      sourceConversationId: "source-contact-1",
      payload: { timestamp: "1700000000123" },
    })

    expect(mockMarkReadByContact).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      contactInboxId: "ci-1",
      contactId: "contact-1",
      seenAt,
    })
    expect(mockEmit).toHaveBeenCalledWith(
      "message:seen",
      expect.objectContaining({ occurredAt: seenAt }),
    )
  })

  test("contactMarkAsRead falls back to one shared Date when payload has no timestamp", async () => {
    await contactMarkAsRead({
      integrationType: "messenger",
      integrationIdentifier: "page-1",
      sourceConversationId: "source-contact-1",
      payload: undefined,
    })

    const markReadProps = firstMarkReadByContactProps()
    const event = mockEmit.mock.calls[0]?.[1] as { occurredAt: Date }

    expect(markReadProps.seenAt).toBeInstanceOf(Date)
    expect(markReadProps.seenAt).toBe(event.occurredAt)
  })

  test("contactMarkAsRead falls back when Messenger webhook timestamp is invalid", async () => {
    await contactMarkAsRead({
      integrationType: "messenger",
      integrationIdentifier: "page-1",
      sourceConversationId: "source-contact-1",
      payload: {
        object: "page",
        entry: [{ messaging: [{ timestamp: "abc" }] }],
      },
    })

    const markReadProps = firstMarkReadByContactProps()
    const event = mockEmit.mock.calls[0]?.[1] as { occurredAt: Date }

    expect(markReadProps.seenAt).toBeInstanceOf(Date)
    expect(markReadProps.seenAt).toBe(event.occurredAt)
  })

  test("contactMarkAsRead skips gracefully when contact inbox is missing", async () => {
    mockFindContactInbox.mockResolvedValueOnce(null)

    await expect(
      contactMarkAsRead({
        integrationType: "messenger",
        integrationIdentifier: "page-1",
        sourceConversationId: "missing-source",
        payload: {
          object: "page",
          entry: [{ messaging: [{ timestamp: 1_700_000_000_123 }] }],
        },
      }),
    ).resolves.toBeUndefined()

    expect(mockMarkReadByContact).not.toHaveBeenCalled()
    expect(mockEmit).not.toHaveBeenCalled()
    expect(mockLoggerWarn).toHaveBeenCalledWith(
      {
        integrationType: "messenger",
        integrationIdentifier: "page-1",
        sourceConversationId: "missing-source",
      },
      "contactMarkAsRead: no contact inbox for this source id, skipping",
    )
  })

  test("contactMarkAsRead skips gracefully when no DM conversation exists", async () => {
    mockFindConversation.mockResolvedValueOnce(undefined)

    await expect(
      contactMarkAsRead({
        integrationType: "messenger",
        integrationIdentifier: "page-1",
        sourceConversationId: "source-contact-1",
        payload: {
          object: "page",
          entry: [{ messaging: [{ timestamp: 1_700_000_000_123 }] }],
        },
      }),
    ).resolves.toBeUndefined()

    expect(mockMarkReadByContact).not.toHaveBeenCalled()
    expect(mockEmit).not.toHaveBeenCalled()
    expect(mockLoggerWarn).toHaveBeenCalledWith(
      {
        integrationType: "messenger",
        integrationIdentifier: "page-1",
        sourceConversationId: "source-contact-1",
        contactInboxId: "ci-1",
        contactId: "contact-1",
      },
      "contactMarkAsRead: no DM conversation for contact inbox, skipping",
    )
  })

  test("contactMarkAsRead writes conversation, contact inbox, and event with the same webhook timestamp", async () => {
    const seenAt = new Date(1_700_000_000_123)

    await contactMarkAsRead({
      integrationType: "messenger",
      integrationIdentifier: "page-1",
      sourceConversationId: "source-contact-1",
      payload: {
        object: "page",
        entry: [{ messaging: [{ timestamp: 1_700_000_000_123 }] }],
      },
    })

    expect(mockMarkReadByContact).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      contactInboxId: "ci-1",
      contactId: "contact-1",
      seenAt,
    })
    expect(mockEmit).toHaveBeenCalledWith(
      "message:seen",
      expect.objectContaining({ occurredAt: seenAt }),
    )
  })

  test("messageStatus read writes conversation, contact inbox, and event with the same WhatsApp seconds timestamp", async () => {
    const seenAt = new Date(1_700_000_000_000)

    await handleMessageStatus({
      integrationType: "whatsapp",
      integrationIdentifier: "phone-number-1",
      payload: {
        messageId: "provider-message-1",
        status: "read",
        timestamp: "1700000000",
      },
    })

    expect(mockMarkReadByContact).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      contactInboxId: "ci-1",
      contactId: "contact-1",
      seenAt,
    })
    expect(mockEmit).toHaveBeenCalledWith(
      "message:seen",
      expect.objectContaining({ occurredAt: seenAt }),
    )
  })

  test("messageStatus delivered emits without updating contactLastReadAt", async () => {
    await handleMessageStatus({
      integrationType: "whatsapp",
      integrationIdentifier: "phone-number-1",
      payload: {
        messageId: "provider-message-1",
        status: "delivered",
        timestamp: "1700000000",
      },
    })

    expect(mockMarkReadByContact).not.toHaveBeenCalled()
    expect(mockEmit).toHaveBeenCalledWith(
      "message:delivered",
      expect.objectContaining({ occurredAt: expect.any(Date) }),
    )
  })

  test("messageStatus read advances the matching tracked WhatsApp part", async () => {
    const createdAt = new Date("2026-11-01T10:00:00.000Z")
    mockFindMessageBySourceId.mockResolvedValueOnce({
      id: "message-1",
      createdAt,
      conversationId: "conv-1",
      contactInboxId: "ci-1",
      workspaceId: "ws-1",
      contentAttributes: {
        delivery: {
          version: 1,
          channel: "whatsapp",
          attemptId: "attempt-1",
          revision: 2,
          status: "sent",
          parts: [
            {
              id: "part-1",
              providerMessageId: "provider-message-1",
              status: "accepted",
            },
          ],
          updatedAt: createdAt.toISOString(),
        },
      },
    })

    await handleMessageStatus({
      integrationType: "whatsapp",
      integrationIdentifier: "phone-number-1",
      payload: {
        messageId: "provider-message-1",
        status: "read",
        timestamp: "1700000000",
      },
    })

    expect(mockTryUpdateDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        contactInboxId: "ci-1",
        conversationId: "conv-1",
        createdAt,
        expected: { attemptId: "attempt-1", revision: 2 },
        id: "message-1",
        workspaceId: "ws-1",
        delivery: expect.objectContaining({
          revision: 3,
          status: "read",
          parts: [
            expect.objectContaining({
              id: "part-1",
              providerMessageId: "provider-message-1",
              status: "read",
            }),
          ],
        }),
      }),
    )
    expect(mockChatQueueAdd).toHaveBeenCalledWith(
      "broadcastEvent",
      expect.objectContaining({
        data: expect.objectContaining({
          workspaceId: "ws-1",
          event: expect.objectContaining({
            eventType: "messageDeliveryUpdated",
            data: expect.objectContaining({
              messageId: "message-1",
              conversationId: "conv-1",
              inboxId: "inbox-1",
              delivery: expect.objectContaining({
                status: "read",
                revision: 3,
              }),
            }),
          }),
        }),
      }),
    )
  })

  test("applies a delivery receipt for any channel, not only WhatsApp", async () => {
    const createdAt = new Date("2026-11-01T10:00:00.000Z")
    mockIdentifyIntegration.mockResolvedValueOnce({
      inbox: { id: "inbox-1", workspaceId: "ws-1", channel: "messenger" },
      integrationRow: { id: "integration-1" },
    })
    mockFindMessageBySourceId.mockResolvedValueOnce({
      id: "message-1",
      createdAt,
      conversationId: "conv-1",
      contactInboxId: "ci-1",
      workspaceId: "ws-1",
      sourceId: "provider-message-1",
      contentAttributes: {
        delivery: {
          version: 1,
          channel: "messenger",
          attemptId: "attempt-1",
          revision: 1,
          status: "sent",
          parts: [
            {
              id: "part-1",
              providerMessageId: "provider-message-1",
              status: "accepted",
            },
          ],
          updatedAt: createdAt.toISOString(),
        },
      },
    })

    await handleMessageStatus({
      integrationType: "messenger",
      integrationIdentifier: "page-1",
      payload: {
        messageId: "provider-message-1",
        status: "read",
        timestamp: "1700000000",
      },
    })

    expect(mockTryUpdateDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        expected: { attemptId: "attempt-1", revision: 1 },
        delivery: expect.objectContaining({
          channel: "messenger",
          status: "read",
          parts: [
            expect.objectContaining({
              providerMessageId: "provider-message-1",
              status: "read",
            }),
          ],
        }),
      }),
    )
    expect(mockChatQueueAdd).toHaveBeenCalledWith(
      "broadcastEvent",
      expect.objectContaining({
        data: expect.objectContaining({
          event: expect.objectContaining({
            eventType: "messageDeliveryUpdated",
          }),
        }),
      }),
    )
  })

  test("keeps an unlisted provider error code when a receipt fails", async () => {
    const createdAt = new Date("2026-11-01T10:00:00.000Z")
    mockIdentifyIntegration.mockResolvedValueOnce({
      inbox: { id: "inbox-1", workspaceId: "ws-1", channel: "api" },
      integrationRow: { id: "integration-1" },
    })
    mockFindMessageBySourceId.mockResolvedValueOnce({
      id: "message-1",
      createdAt,
      conversationId: "conv-1",
      contactInboxId: "ci-1",
      workspaceId: "ws-1",
      sourceId: "provider-message-1",
      contentAttributes: {
        delivery: {
          version: 1,
          channel: "api",
          attemptId: "attempt-1",
          revision: 1,
          status: "sent",
          parts: [
            {
              id: "part-1",
              providerMessageId: "provider-message-1",
              status: "accepted",
            },
          ],
          updatedAt: createdAt.toISOString(),
        },
      },
    })

    await handleMessageStatus({
      integrationType: "api",
      integrationIdentifier: "inbox-1",
      payload: {
        messageId: "provider-message-1",
        status: "failed",
        timestamp: "1700000000",
        error: {
          source: "provider",
          provider: "api",
          code: "custom_998877",
          message: "Provider supplied failure",
        },
      },
    })

    expect(mockTryUpdateDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        delivery: expect.objectContaining({
          status: "failed",
          error: expect.objectContaining({
            provider: "api",
            code: "custom_998877",
            message: "Provider supplied failure",
          }),
        }),
      }),
    )
  })

  test("a stale WhatsApp 131047 failure cannot downgrade a read part", async () => {
    const createdAt = new Date("2026-11-01T10:00:00.000Z")
    mockFindMessageBySourceId.mockResolvedValueOnce({
      id: "message-1",
      createdAt,
      conversationId: "conv-1",
      contactInboxId: "ci-1",
      workspaceId: "ws-1",
      sourceId: "provider-message-1",
      contentAttributes: {
        delivery: {
          version: 1,
          channel: "whatsapp",
          attemptId: "attempt-1",
          revision: 4,
          status: "read",
          parts: [
            {
              id: "part-1",
              providerMessageId: "provider-message-1",
              status: "read",
            },
          ],
          updatedAt: createdAt.toISOString(),
        },
      },
    })

    await handleMessageStatus({
      integrationType: "whatsapp",
      integrationIdentifier: "phone-number-1",
      payload: {
        messageId: "provider-message-1",
        status: "failed",
        timestamp: "1793527200",
        error: {
          code: 131_047,
          message: "Outside the customer service window",
        },
      },
    })

    expect(mockTryUpdateDelivery).not.toHaveBeenCalled()
  })

  test("messageStatus resolves a tracked part through validated callback correlation", async () => {
    const createdAt = new Date("2026-11-01T10:00:00.000Z")
    mockFindMessageById.mockResolvedValueOnce({
      id: "message-1",
      createdAt,
      conversationId: "conv-1",
      contactInboxId: "ci-1",
      workspaceId: "ws-1",
      messageType: "outgoing",
      contentAttributes: {
        delivery: {
          version: 1,
          channel: "whatsapp",
          attemptId: "attempt-1",
          revision: 2,
          status: "sent",
          parts: [
            {
              id: "part-2",
              providerMessageId: "provider-message-2",
              status: "accepted",
            },
          ],
          updatedAt: createdAt.toISOString(),
        },
      },
    })

    await handleMessageStatus({
      integrationType: "whatsapp",
      integrationIdentifier: "phone-number-1",
      payload: {
        messageId: "provider-message-2",
        status: "delivered",
        timestamp: "1700000000",
        callbackData: `cx1:message-1:${createdAt.getTime()}:attempt-1:part-2`,
      },
    })

    expect(mockFindMessageById).toHaveBeenCalledWith({
      id: "message-1",
      createdAt,
      workspaceId: "ws-1",
    })
    expect(mockFindMessageBySourceId).not.toHaveBeenCalled()
    expect(mockTryUpdateDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        expected: { attemptId: "attempt-1", revision: 2 },
        delivery: expect.objectContaining({
          status: "delivered",
          parts: [
            expect.objectContaining({ id: "part-2", status: "delivered" }),
          ],
        }),
      }),
    )
  })

  test("messageStatus failed emits without updating contactLastReadAt", async () => {
    await handleMessageStatus({
      integrationType: "whatsapp",
      integrationIdentifier: "phone-number-1",
      payload: {
        messageId: "provider-message-1",
        status: "failed",
        timestamp: "1700000000",
        error: { code: "bad-template" },
      },
    })

    expect(mockMarkReadByContact).not.toHaveBeenCalled()
    expect(mockEmit).toHaveBeenCalledWith(
      "message:failed",
      expect.objectContaining({
        errorData: { code: "bad-template" },
        occurredAt: expect.any(Date),
      }),
    )
  })

  test("messageStatus read updates contactLastReadAt even when message lookup returns null", async () => {
    await handleMessageStatus({
      integrationType: "whatsapp",
      integrationIdentifier: "phone-number-1",
      payload: {
        messageId: "unknown-message",
        status: "read",
        timestamp: "1700000000",
      },
    })

    expect(mockMarkReadByContact).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      contactInboxId: "ci-1",
      contactId: "contact-1",
      seenAt: new Date(1_700_000_000_000),
    })
  })

  test("messageStatus read keeps millisecond timestamp unchanged", async () => {
    const seenAt = new Date(1_700_000_000_123)

    await handleMessageStatus({
      integrationType: "whatsapp",
      integrationIdentifier: "phone-number-1",
      payload: {
        messageId: "provider-message-1",
        status: "read",
        timestamp: "1700000000123",
      },
    })

    expect(mockMarkReadByContact).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      contactInboxId: "ci-1",
      contactId: "contact-1",
      seenAt,
    })
    expect(mockEmit).toHaveBeenCalledWith(
      "message:seen",
      expect.objectContaining({ occurredAt: seenAt }),
    )
  })

  test("messageStatus read falls back when timestamp is invalid", async () => {
    await handleMessageStatus({
      integrationType: "whatsapp",
      integrationIdentifier: "phone-number-1",
      payload: {
        messageId: "provider-message-1",
        status: "read",
        timestamp: "abc",
      },
    })

    const markReadProps = firstMarkReadByContactProps()
    const event = mockEmit.mock.calls[0]?.[1] as { occurredAt: Date }

    expect(markReadProps.seenAt).toBeInstanceOf(Date)
    expect(markReadProps.seenAt).toBe(event.occurredAt)
  })
})
