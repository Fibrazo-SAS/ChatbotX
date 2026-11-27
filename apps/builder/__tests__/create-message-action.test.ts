// @vitest-environment node

import { beforeEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

const {
  mockChatQueueAdd,
  mockContactInboxUpdateTracking,
  mockContactInboxFindFirst,
  mockCreateMessageRepository,
  mockDbUpdate,
  mockIntegrationQueueAdd,
  mockFindOrFail,
  mockSavedReplyFindVisible,
  mockRepositoryCreate,
  mockRepositoryCreateWithAttachments,
  updateBuilder,
} = vi.hoisted(() => {
  const updateBuilder = {
    set: vi.fn(),
    where: vi.fn(),
  }
  updateBuilder.set.mockReturnValue(updateBuilder)
  updateBuilder.where.mockResolvedValue(undefined)

  const mockRepositoryCreate = vi.fn()

  return {
    mockChatQueueAdd: vi.fn().mockResolvedValue(undefined),
    mockContactInboxUpdateTracking: vi.fn().mockResolvedValue(null),
    mockContactInboxFindFirst: vi.fn(),
    mockFindOrFail: vi.fn(),
    mockSavedReplyFindVisible: vi.fn(),
    mockCreateMessageRepository: vi.fn().mockResolvedValue({
      create: mockRepositoryCreate,
      createWithAttachments: vi.fn(),
    }),
    mockDbUpdate: vi.fn().mockReturnValue(updateBuilder),
    mockIntegrationQueueAdd: vi.fn().mockResolvedValue(undefined),
    mockRepositoryCreate,
    mockRepositoryCreateWithAttachments: vi.fn(),
    updateBuilder,
  }
})

vi.mock("@/lib/safe-action", () => ({
  workspaceActionClient: {
    bindArgsSchemas: vi.fn(() => ({
      inputSchema: vi.fn(() => ({
        action: vi.fn((fn) => fn),
      })),
      action: vi.fn((fn) => fn),
    })),
  },
}))

vi.mock("@chatbotx.io/business", () => ({
  chatSettingsService: {
    get: vi.fn().mockResolvedValue({
      assignReplyToAgent: false,
      prioritizeFewerQueues: false,
      readOnlyOnReply: false,
    }),
  },
  contactInboxService: { updateTracking: mockContactInboxUpdateTracking },
  conversationService: {
    claimUnassignedForAgent: vi.fn().mockResolvedValue(undefined),
  },
  savedReplyService: { findVisible: mockSavedReplyFindVisible },
  sysbrazoClientMultimediaService: {
    associateMessageAttachments: vi.fn().mockResolvedValue(undefined),
  },
  resolveTenantSettings: vi
    .fn()
    .mockResolvedValue({ storageUrl: "https://storage.example.com" }),
}))

vi.mock("@chatbotx.io/business/errors", () => ({
  ChatbotXException: class ChatbotXException extends Error {},
}))

vi.mock("@chatbotx.io/business/utils", () => ({
  getPublicFileUrl: vi.fn((path: string, base: string) => `${base}/${path}`),
}))

vi.mock("@chatbotx.io/database/client", () => ({
  db: {
    query: {
      contactInboxModel: { findFirst: mockContactInboxFindFirst },
    },
    update: mockDbUpdate,
  },
  eq: vi.fn((col: unknown, val: unknown) => ({ __eq: [col, val] })),
  findOrFail: mockFindOrFail,
  sql: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({
    strings,
    values,
  })),
}))

vi.mock("@chatbotx.io/database/repositories", () => ({
  createMessageRepository: mockCreateMessageRepository,
}))

vi.mock("@chatbotx.io/database/schema", () => ({
  contactInboxModel: {
    id: "contactInboxId",
    firstInteractionAt: "firstInteractionAt",
  },
  conversationModel: { id: "conversationId" },
  mediaLibraryFileModel: {},
  mediaLibraryFolderModel: {},
  // media-library/queries/files.ts (pulled in transitively via
  // findMediaLibraryFileByPath) imports ../schema, which calls
  // createSelectSchema(...).extend(...) at module scope.
  createSelectSchema: () => z.object({}),
}))

// create-message.action.ts now imports findMediaLibraryFileByPath, which
// transitively imports the real @/lib/auth/utils -> auth.ts -> server.ts
// (createAuth) unless mocked, and that needs a userModel export this mock
// doesn't provide.
vi.mock("@/lib/auth/utils", () => ({
  assertCurrentUserCanAccessChatbot: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("@chatbotx.io/filesystem", () => ({
  uploadMultipleFiles: vi.fn().mockResolvedValue([
    {
      name: "image",
      mimeType: "image/jpeg",
      originPath: "copied.jpg",
      size: 4,
      fileType: "image",
    },
  ]),
  uploader: {
    getObject: vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3])),
    headObject: vi.fn().mockResolvedValue({ ContentType: "image/jpeg" }),
  },
}))

vi.mock("@chatbotx.io/partysocket-config", () => ({
  RealtimeEventType: { messageCreated: "messageCreated" },
}))

vi.mock("@chatbotx.io/worker-config", () => ({
  ChatJobAction: {
    broadcastEvent: "broadcastEvent",
    sendChannelMessage: "sendChannelMessage",
  },
  chatQueue: { add: mockChatQueueAdd },
  IntegrationJobAction: { sendFlow: "sendFlow" },
  integrationQueue: { add: mockIntegrationQueueAdd },
}))

const { createMessage, createMessageAction, sendSavedReplyParts } =
  await import("../src/features/messages/actions/create-message.action")
// The action wrapper is mocked to expose its server callback for scope tests.
const invokeCreateMessageAction = createMessageAction as unknown as (
  props: unknown,
) => Promise<unknown>

const conversation = {
  id: "conv-1",
  workspaceId: "ws-1",
  contactId: "contact-1",
}

const contactInbox = {
  id: "ci-1",
  inboxId: "inbox-1",
  contactId: "contact-1",
}

describe("createMessage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    updateBuilder.set.mockReturnValue(updateBuilder)
    updateBuilder.where.mockResolvedValue(undefined)
    mockDbUpdate.mockReturnValue(updateBuilder)
    mockRepositoryCreate.mockImplementation((input) =>
      Promise.resolve({
        id: "msg-1",
        ...input,
        sourceId: null,
        updatedAt: input.createdAt,
      }),
    )
    mockCreateMessageRepository.mockResolvedValue({
      create: mockRepositoryCreate,
      createWithAttachments: mockRepositoryCreateWithAttachments,
    })
    mockRepositoryCreateWithAttachments.mockImplementation(
      (input, attachments) =>
        Promise.resolve({ id: "msg-image", ...input, attachments }),
    )
    mockChatQueueAdd.mockResolvedValue(undefined)
  })

  test("uses one shared timestamp for the message and conversation read/activity fields", async () => {
    await createMessage({
      conversation: conversation as never,
      contactInbox: contactInbox as never,
      parsedInput: { text: "hello", clientId: "client-1" },
      user: { id: "user-1" } as never,
    })

    const messageInput = mockRepositoryCreate.mock.calls[0]?.[0] as {
      createdAt: Date
    }
    const conversationSet = updateBuilder.set.mock.calls[0]?.[0] as {
      agentLastReadAt: Date
      lastActivityAt: Date
      adminRepliedAt: Date
    }

    expect(conversationSet.agentLastReadAt).toBe(messageInput.createdAt)
    expect(conversationSet.lastActivityAt).toBe(messageInput.createdAt)
    expect(conversationSet.adminRepliedAt).toBe(messageInput.createdAt)
  })

  test("initializes delivery tracking on the outgoing message before enqueue", async () => {
    await createMessage({
      conversation: conversation as never,
      contactInbox: {
        ...contactInbox,
        channel: "whatsapp",
        lastIncomingMessageAt: new Date(),
      } as never,
      parsedInput: { text: "hello", clientId: "client-1" },
      user: { id: "user-1" } as never,
    })

    const messageInput = mockRepositoryCreate.mock.calls[0]?.[0] as {
      contentAttributes: {
        delivery: {
          attemptId: string
          channel: string
          revision: number
          status: string
          updatedAt: string
          version: number
        }
      }
      createdAt: Date
    }

    expect(messageInput.contentAttributes.delivery).toEqual({
      attemptId: expect.any(String),
      channel: "whatsapp",
      revision: 0,
      status: "queued",
      parts: [],
      updatedAt: messageInput.createdAt.toISOString(),
      version: 1,
    })
    expect(mockChatQueueAdd).toHaveBeenCalledWith(
      "sendChannelMessage",
      expect.objectContaining({
        data: expect.objectContaining({
          message: expect.objectContaining({
            contentAttributes: messageInput.contentAttributes,
          }),
        }),
      }),
    )
  })

  test("fails closed for a WhatsApp send without a valid incoming timestamp", async () => {
    await expect(
      createMessage({
        conversation: conversation as never,
        contactInbox: { ...contactInbox, channel: "whatsapp" } as never,
        parsedInput: { text: "hello", clientId: "client-1" },
        user: { id: "user-1" } as never,
      }),
    ).rejects.toThrow("WhatsApp messaging window is closed")

    expect(mockRepositoryCreate).not.toHaveBeenCalled()
    expect(mockChatQueueAdd).not.toHaveBeenCalled()
  })

  test("updates contact inbox lastMessageAt from the created message timestamp", async () => {
    await createMessage({
      conversation: conversation as never,
      contactInbox: contactInbox as never,
      parsedInput: { text: "hello" },
    })

    const messageInput = mockRepositoryCreate.mock.calls[0]?.[0] as {
      createdAt: Date
    }
    expect(mockContactInboxUpdateTracking).toHaveBeenCalledWith({
      contactInboxId: "ci-1",
      contactId: "contact-1",
      workspaceId: "ws-1",
      data: {
        firstInteractionAt: messageInput.createdAt,
        lastMessageAt: messageInput.createdAt,
      },
    })
  })
})

describe("sendSavedReplyParts", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockDbUpdate.mockReturnValue(updateBuilder)
    updateBuilder.set.mockReturnValue(updateBuilder)
    updateBuilder.where.mockResolvedValue(undefined)
    mockRepositoryCreate.mockImplementation((input) =>
      Promise.resolve({ id: "msg-text", ...input }),
    )
    mockRepositoryCreateWithAttachments.mockImplementation(
      (input, attachments) =>
        Promise.resolve({ id: "msg-image", ...input, attachments }),
    )
    mockCreateMessageRepository.mockResolvedValue({
      create: mockRepositoryCreate,
      createWithAttachments: mockRepositoryCreateWithAttachments,
    })
    mockChatQueueAdd.mockResolvedValue(undefined)
  })

  test("blocks an expired WhatsApp window before creating any row", async () => {
    const result = await sendSavedReplyParts({
      conversation: conversation as never,
      contactInbox: {
        ...contactInbox,
        channel: "whatsapp",
        lastIncomingMessageAt: new Date(0),
      } as never,
      user: { id: "user-1" } as never,
      text: "first",
      caption: "caption",
      imagePath: "image.jpg",
    })
    expect(result.status).toBe("windowClosed")
    expect(mockRepositoryCreate).not.toHaveBeenCalled()
  })

  test("fails closed when WhatsApp has no valid incoming timestamp", async () => {
    const result = await sendSavedReplyParts({
      conversation: conversation as never,
      contactInbox: {
        ...contactInbox,
        channel: "whatsapp",
        lastIncomingMessageAt: null,
      } as never,
      user: { id: "user-1" } as never,
      text: "first",
      caption: "",
      imagePath: null,
    })
    expect(result.status).toBe("windowClosed")
    expect(mockRepositoryCreate).not.toHaveBeenCalled()
  })

  test("enqueues first text and one marked image carrying the editable caption", async () => {
    const result = await sendSavedReplyParts({
      conversation: conversation as never,
      contactInbox: {
        ...contactInbox,
        channel: "webchat",
        lastIncomingMessageAt: null,
      } as never,
      user: { id: "user-1" } as never,
      text: "first",
      caption: "edited caption",
      imagePath: "image.jpg",
    })
    expect(result).toEqual({
      status: "queued",
      queuedParts: [1, 2],
      totalParts: 2,
    })
    expect(mockRepositoryCreate).toHaveBeenCalledWith(
      expect.objectContaining({ text: "first" }),
    )
    expect(mockRepositoryCreateWithAttachments).toHaveBeenCalledWith(
      expect.objectContaining({
        text: "edited caption",
        contentAttributes: expect.objectContaining({
          savedReplyImageCaption: true,
          delivery: expect.objectContaining({
            status: "queued",
            channel: "webchat",
          }),
        }),
      }),
      expect.any(Array),
    )
  })

  test("reports partial failure without attempting the image after text send fails", async () => {
    mockRepositoryCreate.mockRejectedValueOnce(new Error("text failed"))
    const result = await sendSavedReplyParts({
      conversation: conversation as never,
      contactInbox: {
        ...contactInbox,
        channel: "webchat",
        lastIncomingMessageAt: null,
      } as never,
      user: { id: "user-1" } as never,
      text: "first",
      caption: "caption",
      imagePath: "image.jpg",
    })
    expect(result).toEqual({
      status: "partial",
      queuedParts: [],
      totalParts: 2,
    })
    expect(mockRepositoryCreateWithAttachments).not.toHaveBeenCalled()
  })

  test("does not report a part queued when its channel job failed to enqueue", async () => {
    mockChatQueueAdd.mockImplementation((action) =>
      action === "sendChannelMessage"
        ? Promise.reject(new Error("queue unavailable"))
        : Promise.resolve(undefined),
    )
    const result = await sendSavedReplyParts({
      conversation: conversation as never,
      contactInbox: {
        ...contactInbox,
        channel: "webchat",
        lastIncomingMessageAt: null,
      } as never,
      user: { id: "user-1" } as never,
      text: "first",
      caption: "caption",
      imagePath: "image.jpg",
    })
    expect(result).toEqual({
      status: "partial",
      queuedParts: [],
      totalParts: 2,
    })
    expect(mockRepositoryCreateWithAttachments).not.toHaveBeenCalled()
  })
})

describe("createMessageAction saved reply scope", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockFindOrFail.mockResolvedValue(conversation)
    mockSavedReplyFindVisible.mockResolvedValue({
      text: "saved",
      imagePath: null,
      secondText: null,
    })
  })

  test("rejects an inbox from another workspace before loading the saved reply", async () => {
    mockContactInboxFindFirst.mockResolvedValue({
      ...contactInbox,
      channel: "whatsapp",
      inbox: { workspaceId: "other-workspace" },
    })
    await expect(
      invokeCreateMessageAction({
        bindArgsParsedInputs: ["ws-1", "conv-1"],
        parsedInput: {
          savedReplyId: "123",
          contactInboxId: "ci-1",
          text: "hello",
        },
        ctx: { user: { id: "user-1" } },
      }),
    ).rejects.toThrow("Inbox not found")
    expect(mockSavedReplyFindVisible).not.toHaveBeenCalled()
    expect(mockContactInboxFindFirst).toHaveBeenCalledWith({
      where: { id: "ci-1", contactId: "contact-1" },
      with: { inbox: true },
    })
  })

  test("looks up saved reply with workspace and the authenticated user", async () => {
    mockContactInboxFindFirst.mockResolvedValue({
      ...contactInbox,
      channel: "whatsapp",
      lastIncomingMessageAt: new Date(0),
      inbox: { workspaceId: "ws-1" },
    })
    const result = await invokeCreateMessageAction({
      bindArgsParsedInputs: ["ws-1", "conv-1"],
      parsedInput: {
        savedReplyId: "123",
        contactInboxId: "ci-1",
        text: "hello",
      },
      ctx: { user: { id: "user-1" } },
    })
    expect(mockSavedReplyFindVisible).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      id: "123",
      userId: "user-1",
    })
    expect(result).toEqual({
      status: "windowClosed",
      queuedParts: [],
      totalParts: 1,
    })
  })
})
