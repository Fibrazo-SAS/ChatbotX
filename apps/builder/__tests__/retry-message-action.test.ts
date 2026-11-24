// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  contactInboxFindBy: vi.fn(),
  conversationFindBy: vi.fn(),
  createId: vi.fn(),
  inboxFind: vi.fn(),
  messageFindByIdWithAttachments: vi.fn(),
  tryUpdateDelivery: vi.fn(),
  queueAdd: vi.fn(),
}))

vi.mock("@chatbotx.io/business", () => ({
  contactInboxService: { findBy: mocks.contactInboxFindBy },
  conversationService: { findBy: mocks.conversationFindBy },
  inboxService: { find: mocks.inboxFind },
  messageService: {
    findByIdWithAttachments: mocks.messageFindByIdWithAttachments,
    tryUpdateDelivery: mocks.tryUpdateDelivery,
  },
}))

vi.mock("@chatbotx.io/business/errors", () => ({
  ChatbotXException: class ChatbotXException extends Error {
    readonly code?: string
    readonly statusCode?: number

    constructor(message: string, code?: string, statusCode?: number) {
      super(message)
      this.code = code
      this.statusCode = statusCode
    }
  },
}))

vi.mock("@chatbotx.io/utils", () => ({
  createId: mocks.createId,
}))

vi.mock("@chatbotx.io/worker-config", () => ({
  ChatJobAction: { sendChannelMessage: "sendChannelMessage" },
  chatQueue: { add: mocks.queueAdd },
}))

vi.mock("@/lib/safe-action", () => {
  const client = {
    inputSchema: () => client,
    action: (handler: (props: unknown) => unknown) => handler,
  }
  return { workspaceActionClient: client }
})

const { retryMessage } = await import(
  "../src/features/messages/actions/retry-message.action"
)

const createdAt = new Date("2026-01-01T00:00:00.000Z")
const failedDelivery = {
  version: 1 as const,
  channel: "whatsapp",
  attemptId: "first-attempt",
  revision: 4,
  status: "failed" as const,
  parts: [
    { id: "text", status: "failed" as const },
    {
      id: "attachment-1",
      status: "accepted" as const,
      providerMessageId: "p1",
    },
  ],
  updatedAt: createdAt.toISOString(),
  error: {
    source: "provider" as const,
    provider: "whatsapp",
    code: 500,
    message: "Rejected",
  },
}

const originalMessage = () => ({
  id: "message-1",
  createdAt,
  workspaceId: "workspace-1",
  conversationId: "conversation-1",
  contactInboxId: "contact-inbox-1",
  messageType: "outgoing",
  type: "text",
  text: "persisted text",
  contentAttributes: { delivery: failedDelivery, unrelated: "preserved" },
  attachments: [
    {
      id: "attachment-1",
      originPath: "private/persisted-file",
      mimeType: "image/png",
    },
  ],
})

const conversation = {
  id: "conversation-1",
  workspaceId: "workspace-1",
  contactId: "contact-1",
}

const contactInbox = {
  id: "contact-inbox-1",
  inboxId: "inbox-1",
  contactId: "contact-1",
  channel: "whatsapp",
  lastIncomingMessageAt: new Date(),
}

const input = {
  workspaceId: "workspace-1",
  parsedInput: { id: "message-1", createdAt },
}

function configureValidMessage() {
  mocks.messageFindByIdWithAttachments.mockImplementation(async () =>
    originalMessage(),
  )
  mocks.conversationFindBy.mockResolvedValue(conversation)
  mocks.contactInboxFindBy.mockResolvedValue(contactInbox)
  mocks.inboxFind.mockResolvedValue({
    id: "inbox-1",
    workspaceId: "workspace-1",
    channel: "whatsapp",
  })
  mocks.createId.mockReturnValue("retry-attempt")
  mocks.tryUpdateDelivery.mockResolvedValue({ id: "message-1" })
  mocks.queueAdd.mockResolvedValue({})
}

describe("retryMessage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    configureValidMessage()
  })

  test("claims and queues a retry from persisted message data only", async () => {
    await retryMessage(input)

    expect(mocks.tryUpdateDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        contactInboxId: "contact-inbox-1",
        conversationId: "conversation-1",
        expected: { attemptId: "first-attempt", revision: 4 },
        id: "message-1",
        workspaceId: "workspace-1",
        delivery: expect.objectContaining({
          attemptId: "retry-attempt",
          revision: 5,
          status: "queued",
          parts: [
            { id: "text", status: "not_dispatched" },
            {
              id: "attachment-1",
              status: "accepted",
              providerMessageId: "p1",
            },
          ],
        }),
      }),
    )
    expect(mocks.queueAdd).toHaveBeenCalledWith(
      "sendChannelMessage",
      expect.objectContaining({
        data: expect.objectContaining({
          conversation,
          contactInbox,
          message: expect.objectContaining({
            text: "persisted text",
            attachments: originalMessage().attachments,
            contentAttributes: expect.objectContaining({
              unrelated: "preserved",
              delivery: expect.objectContaining({ attemptId: "retry-attempt" }),
            }),
          }),
          sendFrom: "inbox",
        }),
      }),
      { jobId: `retry-message-1-${createdAt.getTime()}-retry-attempt` },
    )
  })

  test("does not claim a second attempt when an active part exists", async () => {
    mocks.messageFindByIdWithAttachments.mockResolvedValue({
      ...originalMessage(),
      contentAttributes: {
        delivery: {
          ...failedDelivery,
          parts: [
            { id: "text", status: "failed" },
            { id: "attachment-1", status: "sending" },
          ],
        },
      },
    })

    await expect(retryMessage(input)).rejects.toThrow(
      "Message is not eligible for retry",
    )
    expect(mocks.tryUpdateDelivery).not.toHaveBeenCalled()
    expect(mocks.queueAdd).not.toHaveBeenCalled()
  })

  test("keeps accepted and ambiguous parts out of a partial retry", async () => {
    mocks.messageFindByIdWithAttachments.mockResolvedValue({
      ...originalMessage(),
      contentAttributes: {
        delivery: {
          ...failedDelivery,
          parts: [
            { id: "text", status: "failed" },
            { id: "accepted", status: "accepted", providerMessageId: "p1" },
            { id: "ambiguous", status: "unknown" },
          ],
        },
      },
    })

    await retryMessage(input)

    expect(mocks.tryUpdateDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        delivery: expect.objectContaining({
          parts: [
            { id: "text", status: "not_dispatched" },
            { id: "accepted", status: "accepted", providerMessageId: "p1" },
            { id: "ambiguous", status: "unknown" },
          ],
        }),
      }),
    )
  })

  test("recovers a queued claim with the same attempt after an enqueue failure", async () => {
    let stored = originalMessage()
    mocks.messageFindByIdWithAttachments.mockImplementation(async () => stored)
    mocks.tryUpdateDelivery.mockImplementation(({ delivery }) => {
      stored = {
        ...stored,
        contentAttributes: { ...stored.contentAttributes, delivery },
      }
      return { id: stored.id }
    })
    mocks.queueAdd
      .mockRejectedValueOnce(new Error("queue unavailable"))
      .mockResolvedValueOnce({})

    await expect(retryMessage(input)).rejects.toThrow("queue unavailable")
    const claimedAttempt = stored.contentAttributes.delivery.attemptId

    await retryMessage(input)

    expect(mocks.createId).toHaveBeenCalledOnce()
    expect(mocks.tryUpdateDelivery).toHaveBeenCalledOnce()
    expect(claimedAttempt).toBe("retry-attempt")
    expect(mocks.queueAdd).toHaveBeenCalledWith(
      "sendChannelMessage",
      expect.anything(),
      { jobId: `retry-message-1-${createdAt.getTime()}-retry-attempt` },
    )
    expect(mocks.queueAdd).toHaveBeenCalledTimes(2)
  })

  test("rejects a message owned by a different conversation contact", async () => {
    mocks.conversationFindBy.mockResolvedValue({
      ...conversation,
      contactId: "other-contact",
    })

    await expect(retryMessage(input)).rejects.toThrow(
      "Message is not eligible for retry",
    )
    expect(mocks.tryUpdateDelivery).not.toHaveBeenCalled()
    expect(mocks.queueAdd).not.toHaveBeenCalled()
  })
})
