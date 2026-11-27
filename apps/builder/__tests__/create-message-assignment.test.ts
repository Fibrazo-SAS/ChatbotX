// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"
import { CONVERSATION_ASSIGNED_TO_ANOTHER_AGENT_MESSAGE } from "../src/features/messages/utils/assignment-error"

const mocks = vi.hoisted(() => ({
  associateMessageAttachments: vi.fn(),
  chatQueueAdd: vi.fn(),
  chatSettingsGet: vi.fn(),
  claimUnassignedForAgent: vi.fn(),
  contactInboxFindFirst: vi.fn(),
  copyObject: vi.fn(),
  createMessageRepository: vi.fn(),
  dbUpdate: vi.fn(),
  findConversation: vi.fn(),
  findMediaLibraryFileById: vi.fn(),
  findMediaLibraryFileByPath: vi.fn(),
  findOrCreateConversation: vi.fn(),
  getObject: vi.fn(),
  headObject: vi.fn(),
  integrationQueueAdd: vi.fn(),
  renderSavedReplyText: vi.fn(),
  repositoryCreate: vi.fn(),
  repositoryCreateWithAttachments: vi.fn(),
  resolveTenantSettings: vi.fn(),
  savedReplyFindVisible: vi.fn(),
  updateTracking: vi.fn(),
  uploadMultipleFiles: vi.fn(),
}))

vi.mock("@/lib/safe-action", () => {
  const client = {
    bindArgsSchemas: () => client,
    inputSchema: () => client,
    action: (handler: (props: unknown) => unknown) => handler,
  }
  return { workspaceActionClient: client }
})

vi.mock("@chatbotx.io/business", () => ({
  chatSettingsService: { get: mocks.chatSettingsGet },
  contactInboxService: { updateTracking: mocks.updateTracking },
  conversationService: {
    claimUnassignedForAgent: mocks.claimUnassignedForAgent,
    findOrCreate: mocks.findOrCreateConversation,
  },
  renderSavedReplyText: mocks.renderSavedReplyText,
  resolveTenantSettings: mocks.resolveTenantSettings,
  savedReplyService: { findVisible: mocks.savedReplyFindVisible },
  sysbrazoClientMultimediaService: {
    associateMessageAttachments: mocks.associateMessageAttachments,
  },
}))

vi.mock("@chatbotx.io/business/errors", () => ({
  ChatbotXException: class ChatbotXException extends Error {
    readonly code?: string
    readonly httpStatusCode?: number

    constructor(message: string, code?: string, httpStatusCode?: number) {
      super(message)
      this.code = code
      this.httpStatusCode = httpStatusCode
    }
  },
}))

vi.mock("@chatbotx.io/business/utils", () => ({
  getPublicFileUrl: (path: string, base: string) => `${base}/${path}`,
}))

vi.mock("@chatbotx.io/database/client", () => ({
  db: {
    query: {
      contactInboxModel: { findFirst: mocks.contactInboxFindFirst },
    },
    update: mocks.dbUpdate,
  },
  eq: (column: unknown, value: unknown) => ({ column, value }),
  findOrFail: mocks.findConversation,
}))

vi.mock("@chatbotx.io/database/repositories", () => ({
  createMessageRepository: mocks.createMessageRepository,
}))

vi.mock("@chatbotx.io/database/schema", () => ({
  conversationModel: { id: "conversationId" },
}))

vi.mock("@chatbotx.io/filesystem", () => ({
  guessFileTypeFromMimeType: () => "image",
  pathJoin: (...parts: string[]) => parts.join("/"),
  uploader: {
    copyObject: mocks.copyObject,
    getObject: mocks.getObject,
    headObject: mocks.headObject,
  },
  uploadMultipleFiles: mocks.uploadMultipleFiles,
}))

vi.mock("@chatbotx.io/partysocket-config", () => ({
  RealtimeEventType: { messageCreated: "messageCreated" },
}))

vi.mock("@chatbotx.io/utils", () => ({
  createId: () => "generated-id",
  zodBigintAsString: () => z.string(),
}))

vi.mock("@chatbotx.io/worker-config", () => ({
  ChatJobAction: {
    broadcastEvent: "broadcastEvent",
    checkOutboundAutomatedResponse: "checkOutboundAutomatedResponse",
    sendChannelMessage: "sendChannelMessage",
  },
  chatQueue: { add: mocks.chatQueueAdd },
  IntegrationJobAction: { sendFlow: "sendFlow" },
  integrationQueue: { add: mocks.integrationQueueAdd },
}))

vi.mock("@/features/media-library/queries/files", () => ({
  findMediaLibraryFileById: mocks.findMediaLibraryFileById,
  findMediaLibraryFileByPath: mocks.findMediaLibraryFileByPath,
}))

vi.mock("@/lib/log", () => ({
  logger: { error: vi.fn() },
}))

vi.mock("../src/features/messages/schema/mutation", () => ({
  createMessageRequest: z.unknown(),
}))

const { createMessage, createMessageAction } = await import(
  "../src/features/messages/actions/create-message.action"
)
// Expose the server callback without importing authentication or infrastructure.
const invokeCreateMessageAction = createMessageAction as unknown as (
  props: unknown,
) => Promise<unknown>

const conversation = {
  id: "conversation-1",
  workspaceId: "workspace-1",
  contactId: "contact-1",
  assignedUserId: null,
  assignedTeamId: null,
}
const contactInbox = {
  id: "contact-inbox-1",
  inboxId: "inbox-1",
  contactId: "contact-1",
  channel: "messenger",
  lastIncomingMessageAt: new Date(),
  inbox: { workspaceId: "workspace-1" },
}
const uploadedFile = {
  name: "image.png",
  mimeType: "image/png",
  originPath: "conversation/image.png",
  size: 1,
  fileType: "image",
}
const file = new File(["image"], "image.png", { type: "image/png" })

function invokeAction(parsedInput: unknown) {
  return invokeCreateMessageAction({
    bindArgsParsedInputs: ["workspace-1", "conversation-1"],
    parsedInput,
    ctx: { user: { id: "user-1" } },
  })
}

function expectNoSendSideEffects() {
  for (const sideEffect of [
    mocks.associateMessageAttachments,
    mocks.chatQueueAdd,
    mocks.copyObject,
    mocks.createMessageRepository,
    mocks.dbUpdate,
    mocks.findMediaLibraryFileById,
    mocks.findMediaLibraryFileByPath,
    mocks.getObject,
    mocks.headObject,
    mocks.integrationQueueAdd,
    mocks.repositoryCreate,
    mocks.repositoryCreateWithAttachments,
    mocks.resolveTenantSettings,
    mocks.updateTracking,
    mocks.uploadMultipleFiles,
  ]) {
    expect(sideEffect).not.toHaveBeenCalled()
  }
}

describe("createMessageAction assignment boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.findConversation.mockResolvedValue(conversation)
    mocks.contactInboxFindFirst.mockResolvedValue(contactInbox)
    mocks.resolveTenantSettings.mockResolvedValue({
      storageUrl: "https://storage.example.com",
    })
    mocks.createMessageRepository.mockResolvedValue({
      create: mocks.repositoryCreate,
      createWithAttachments: mocks.repositoryCreateWithAttachments,
    })
    mocks.repositoryCreate.mockImplementation(async (input) => ({
      ...input,
      id: "message-1",
    }))
    mocks.repositoryCreateWithAttachments.mockImplementation(
      async (input, attachments) => ({
        ...input,
        id: "message-with-image",
        attachments,
      }),
    )
    mocks.dbUpdate.mockReturnValue({
      set: () => ({ where: vi.fn().mockResolvedValue(undefined) }),
    })
    mocks.uploadMultipleFiles.mockResolvedValue([uploadedFile])
    mocks.getObject.mockResolvedValue(new Uint8Array([1]))
    mocks.headObject.mockResolvedValue({ ContentType: "image/png" })
    mocks.savedReplyFindVisible.mockResolvedValue({
      text: "saved",
      textDocument: null,
      imagePath: "saved/image.png",
      secondText: "caption",
    })
    mocks.renderSavedReplyText.mockReturnValue("formatted saved reply")
    mocks.chatSettingsGet.mockResolvedValue({
      assignReplyToAgent: false,
      prioritizeFewerQueues: false,
      readOnlyOnReply: false,
    })
    mocks.claimUnassignedForAgent.mockResolvedValue(undefined)
  })

  test.each([
    ["text", { text: "hello" }],
    ["upload", { text: "hello", files: [file], isPrivateReply: true }],
    ["media library", { mediaFileIds: ["media-1"] }],
    ["flow", { flowId: "flow-1", nodeId: "node-1" }],
    [
      "saved reply",
      {
        savedReplyId: "saved-1",
        contactInboxId: "contact-inbox-1",
        text: "saved",
      },
    ],
    ["invalid saved reply", { savedReplyId: "saved-1" }],
  ])("rejects another advisor before the %s branch or any side effect", async (_label, parsedInput) => {
    mocks.findConversation.mockResolvedValue({
      ...conversation,
      assignedUserId: "other-user",
    })

    await expect(invokeAction(parsedInput)).rejects.toMatchObject({
      message: CONVERSATION_ASSIGNED_TO_ANOTHER_AGENT_MESSAGE,
      code: "conversationAssignedToAnotherAgent",
      httpStatusCode: 403,
    })

    expect(mocks.findConversation).toHaveBeenCalledWith({
      table: { id: "conversationId" },
      where: { id: "conversation-1", workspaceId: "workspace-1" },
      message: "Conversation not found",
    })
    expect(mocks.contactInboxFindFirst).not.toHaveBeenCalled()
    expect(mocks.findOrCreateConversation).not.toHaveBeenCalled()
    expect(mocks.savedReplyFindVisible).not.toHaveBeenCalled()
    expect(mocks.renderSavedReplyText).not.toHaveBeenCalled()
    expectNoSendSideEffects()
  })

  test.each([
    ["upload", { text: "private reply", files: [file] }],
    ["media library", { mediaFileIds: ["media-1"] }],
  ])("rejects a private reply %s to another advisor's resolved DM before send side effects", async (_label, parsedInput) => {
    mocks.findOrCreateConversation.mockResolvedValue({
      ...conversation,
      id: "dm-conversation-1",
      assignedUserId: "other-user",
    })

    await expect(
      invokeAction({
        ...parsedInput,
        isPrivateReply: true,
        advisorUserId: "other-user",
      }),
    ).rejects.toMatchObject({
      message: CONVERSATION_ASSIGNED_TO_ANOTHER_AGENT_MESSAGE,
      code: "conversationAssignedToAnotherAgent",
      httpStatusCode: 403,
    })

    expect(mocks.findOrCreateConversation).toHaveBeenCalledWith({
      workspaceId: "workspace-1",
      contactId: "contact-1",
      sourceId: null,
    })
    expectNoSendSideEffects()
  })

  test.each([
    ["self", "user-1", null],
    ["unassigned", null, null],
    ["team", null, "team-1"],
  ])("allows a private reply to a %s DM and uses the resolved destination", async (_label, assignedUserId, assignedTeamId) => {
    const targetConversation = {
      ...conversation,
      id: "dm-conversation-1",
      assignedUserId,
      assignedTeamId,
    }
    mocks.findOrCreateConversation.mockResolvedValue(targetConversation)

    await invokeAction({
      text: "private reply",
      files: [file],
      isPrivateReply: true,
    })

    expect(mocks.uploadMultipleFiles).toHaveBeenCalledWith(
      [file],
      "public/space/workspace-1/conversations/dm-conversation-1",
    )
    expect(mocks.repositoryCreateWithAttachments).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "workspace-1",
        conversationId: "dm-conversation-1",
        senderId: "user-1",
        contentAttributes: expect.objectContaining({ isPrivateReply: true }),
      }),
      [
        {
          ...uploadedFile,
          workspaceId: "workspace-1",
          conversationId: "dm-conversation-1",
        },
      ],
    )
    expect(mocks.associateMessageAttachments).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: "dm-conversation-1" }),
    )
    expect(mocks.chatQueueAdd).toHaveBeenCalledWith(
      "sendChannelMessage",
      expect.objectContaining({
        data: expect.objectContaining({
          conversation: targetConversation,
          contactInbox,
          message: expect.objectContaining({
            conversationId: "dm-conversation-1",
            senderId: "user-1",
          }),
        }),
      }),
    )
  })

  test("keeps helper sends without advisorUserId unchanged for an assigned DM", async () => {
    const targetConversation = {
      ...conversation,
      id: "dm-conversation-1",
      assignedUserId: "other-user",
    }
    mocks.findOrCreateConversation.mockResolvedValue(targetConversation)

    await createMessage({
      conversation: conversation as never,
      contactInbox: contactInbox as never,
      parsedInput: { text: "API reply", isPrivateReply: true },
    })

    expect(mocks.repositoryCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: "dm-conversation-1",
        senderType: "api",
        senderId: null,
      }),
    )
    expect(mocks.chatQueueAdd).toHaveBeenCalledWith(
      "sendChannelMessage",
      expect.objectContaining({
        data: expect.objectContaining({ conversation: targetConversation }),
      }),
    )
  })

  test.each([
    ["self", "user-1", null],
    ["unassigned", null, null],
    ["team", null, "team-1"],
  ])("allows a %s assignment and sends the authenticated user's upload to the loaded conversation", async (_label, assignedUserId, assignedTeamId) => {
    const assignedConversation = {
      ...conversation,
      assignedUserId,
      assignedTeamId,
    }
    mocks.findConversation.mockResolvedValue(assignedConversation)

    await invokeAction({
      text: "hello",
      files: [file],
      inboxId: "inbox-1",
      userId: "untrusted-user",
    })

    expect(mocks.uploadMultipleFiles).toHaveBeenCalledWith(
      [file],
      "public/space/workspace-1/conversations/conversation-1",
    )
    expect(mocks.contactInboxFindFirst).toHaveBeenCalledWith({
      where: { contactId: "contact-1", inboxId: "inbox-1" },
      orderBy: { lastMessageAt: "desc" },
    })
    expect(mocks.repositoryCreateWithAttachments).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "workspace-1",
        conversationId: "conversation-1",
        contactInboxId: "contact-inbox-1",
        senderType: "user",
        senderId: "user-1",
      }),
      [
        {
          ...uploadedFile,
          workspaceId: "workspace-1",
          conversationId: "conversation-1",
        },
      ],
    )
    expect(mocks.updateTracking).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "workspace-1",
        contactInboxId: "contact-inbox-1",
        contactId: "contact-1",
      }),
    )
    expect(mocks.chatQueueAdd).toHaveBeenCalledWith(
      "sendChannelMessage",
      expect.objectContaining({
        data: expect.objectContaining({
          conversation: assignedConversation,
          contactInbox,
          sendFrom: "inbox",
          message: expect.objectContaining({
            conversationId: "conversation-1",
            senderId: "user-1",
          }),
        }),
      }),
    )
  })

  test.each([
    ["self", "user-1", null],
    ["unassigned", null, null],
    ["team", null, "team-1"],
  ])("allows a saved reply for a %s assignment", async (_label, assignedUserId, assignedTeamId) => {
    mocks.findConversation.mockResolvedValue({
      ...conversation,
      assignedUserId,
      assignedTeamId,
    })

    await expect(
      invokeAction({
        savedReplyId: "saved-1",
        contactInboxId: "contact-inbox-1",
        text: "saved",
      }),
    ).resolves.toEqual({
      status: "queued",
      queuedParts: [1, 2],
      totalParts: 2,
    })

    expect(mocks.savedReplyFindVisible).toHaveBeenCalledWith({
      id: "saved-1",
      workspaceId: "workspace-1",
      userId: "user-1",
    })
    expect(mocks.repositoryCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        text: "formatted saved reply",
        conversationId: "conversation-1",
        senderId: "user-1",
      }),
    )
    expect(mocks.getObject).toHaveBeenCalledWith("saved/image.png")
    expect(
      mocks.chatQueueAdd.mock.calls.filter(
        ([action]) => action === "sendChannelMessage",
      ),
    ).toHaveLength(2)
  })

  test("does not claim the conversation for the replying agent by default", async () => {
    await invokeAction({ text: "hello" })
    expect(mocks.claimUnassignedForAgent).not.toHaveBeenCalled()
  })

  test("claims an unassigned conversation when the workspace enables it", async () => {
    mocks.chatSettingsGet.mockResolvedValue({
      assignReplyToAgent: true,
      prioritizeFewerQueues: false,
      readOnlyOnReply: false,
    })

    await invokeAction({ text: "hello" })

    expect(mocks.claimUnassignedForAgent).toHaveBeenCalledExactlyOnceWith({
      workspaceId: "workspace-1",
      conversationId: "conversation-1",
      actorUserId: "user-1",
    })
  })
})
