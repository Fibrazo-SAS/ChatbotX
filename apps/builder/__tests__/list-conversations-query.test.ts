// @vitest-environment node

import { endOfHour } from "date-fns"
import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => {
  const repo = {
    countByConversationIds: vi.fn().mockResolvedValue({}),
    findLastByConversation: vi.fn().mockResolvedValue([]),
  }
  return {
    assertCurrentUserCanAccessChatbot: vi.fn().mockResolvedValue(undefined),
    buildConversationFilterSummaryWheres: vi.fn().mockReturnValue({
      assigneeWhere: {},
      baseWhere: {},
      channelWhere: {},
      filteredWhere: {},
      mineWhere: {},
      unassignedWhere: {},
      unreadWhere: {},
    }),
    buildConversationWhere: vi.fn().mockReturnValue({}),
    createMessageRepository: vi.fn().mockResolvedValue(repo),
    getFilterSummary: vi.fn().mockResolvedValue({
      assigneeInboxTeams: [],
      assigneeUsers: [],
      channels: [],
      direct: {
        massiveSysbrazoIncident: 0,
        mine: 0,
        openSysbrazoTicket: 0,
        unassigned: 0,
        unread: 0,
      },
      filteredTotal: 0,
      total: 0,
    }),
    listAttentionQueues: vi.fn().mockResolvedValue([]),
    findManyQuery: vi.fn().mockResolvedValue([]),
    findWithFullRelations: vi.fn().mockResolvedValue(null),
    getCurrentUserAndTargetWorkspace: vi.fn().mockResolvedValue(null),
    findActiveContext: vi.fn().mockResolvedValue(null),
    // Identity mock: resolveLastMessageSinceTime's output becomes exactly the
    // anchor it was given, so assertions can compare sinceTime straight
    // against each conversation's own lastActivityAt.
    getSafeSinceTime: vi.fn((value: Date | undefined) => value),
    notFoundException: (message: string) => new Error(message),
    repo,
  }
})

vi.mock("@chatbotx.io/business", () => ({
  attentionQueueService: {
    list: mocks.listAttentionQueues,
  },
  conversationService: {
    findManyQuery: mocks.findManyQuery,
    findWithFullRelations: mocks.findWithFullRelations,
    getFilterSummary: mocks.getFilterSummary,
  },
  sysbrazoClientMultimediaService: {
    findActiveContext: mocks.findActiveContext,
  },
}))

vi.mock("@chatbotx.io/business/errors", () => ({
  notFoundException: mocks.notFoundException,
}))

vi.mock("@chatbotx.io/database/repositories", () => ({
  createMessageRepository: mocks.createMessageRepository,
  getSafeSinceTime: mocks.getSafeSinceTime,
}))

vi.mock("@/lib/auth/utils", () => ({
  assertCurrentUserCanAccessChatbot: mocks.assertCurrentUserCanAccessChatbot,
  getCurrentUserAndTargetWorkspace: mocks.getCurrentUserAndTargetWorkspace,
}))

vi.mock(
  "../src/features/conversations/queries/build-conversation-where",
  () => ({
    buildConversationFilterSummaryWheres:
      mocks.buildConversationFilterSummaryWheres,
    buildConversationWhere: mocks.buildConversationWhere,
  }),
)

const { listConversations, findConversation, getConversationFilterSummary } =
  await import("../src/features/conversations/queries/list-conversations.query")

describe("listConversations / findConversation last-message sinceTime", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.createMessageRepository.mockResolvedValue(mocks.repo)
    mocks.repo.countByConversationIds.mockResolvedValue({})
    mocks.repo.findLastByConversation.mockResolvedValue([])
    mocks.getCurrentUserAndTargetWorkspace.mockResolvedValue(null)
    mocks.buildConversationWhere.mockReturnValue({})
    mocks.getFilterSummary.mockResolvedValue({
      assigneeInboxTeams: [],
      assigneeUsers: [],
      channels: [],
      direct: {
        massiveSysbrazoIncident: 0,
        mine: 0,
        openSysbrazoTicket: 0,
        unassigned: 0,
        unread: 0,
      },
      filteredTotal: 0,
      total: 0,
    })
  })

  test("checks targeted membership with the same authenticated filters independent of cursor pagination", async () => {
    mocks.findManyQuery.mockResolvedValueOnce([])
    mocks.buildConversationWhere.mockReturnValueOnce({
      workspaceId: "ws-1",
      assignedUserId: "me",
    })
    await listConversations(
      {
        workspaceId: "ws-1",
        mineOnly: true,
        cursor: "ignored-for-membership",
        perPage: 1,
      },
      ["target", "off-page"],
    )
    expect(mocks.assertCurrentUserCanAccessChatbot).toHaveBeenCalledWith("ws-1")
    expect(mocks.findManyQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            { workspaceId: "ws-1", assignedUserId: "me" },
            { id: { in: ["target", "off-page"] } },
          ],
        },
        limit: 3,
      }),
    )
    expect(mocks.buildConversationWhere).toHaveBeenCalledWith(
      "ws-1",
      expect.objectContaining({ mineOnly: true }),
      null,
      expect.anything(),
    )
  })

  test.each([
    [{ contacts: true }, true],
    [{ superAdmin: true, onlyAssignedContacts: true }, true],
    [{ contacts: true, onlyAssignedContacts: true }, false],
    [{ onlyAssignedContacts: true }, false],
    [{}, false],
  ])("scopes unassigned postponements for member permissions %j", async (permissions, allowed) => {
    mocks.getCurrentUserAndTargetWorkspace.mockResolvedValue({
      user: { id: "me" },
      targetWorkspaceMember: { permissions },
    })

    const input = { workspaceId: "ws-1", postponedOnly: true }
    await listConversations(input, ["chat"])
    expect(mocks.buildConversationWhere).toHaveBeenCalledWith(
      "ws-1",
      expect.anything(),
      null,
      expect.objectContaining({ includeUnassignedPostponed: allowed }),
    )
    expect(mocks.buildConversationFilterSummaryWheres).toHaveBeenCalledWith(
      "ws-1",
      expect.anything(),
      expect.objectContaining({ includeUnassignedPostponed: allowed }),
    )

    vi.clearAllMocks()
    await getConversationFilterSummary(input)
    expect(mocks.buildConversationFilterSummaryWheres).toHaveBeenCalledWith(
      "ws-1",
      expect.anything(),
      expect.objectContaining({ includeUnassignedPostponed: allowed }),
    )
  })

  test("anchors each conversation's sinceTime on its own lastActivityAt, not a shared contactInbox anchor", async () => {
    // Same contact, same shared ContactInbox (its lastMessageAt would reflect
    // whichever conversation was most recently active — irrelevant here since
    // the fix no longer reads it at all), but two conversations with
    // different lastActivityAt: an older comment thread and a newer DM.
    const sharedContactInbox = {
      id: "ci-1",
      contactId: "contact-1",
      lastMessageAt: new Date("2026-06-10T00:00:00Z"),
    }
    const olderCommentConversation = {
      id: "conv-comment",
      contactId: "contact-1",
      lastActivityAt: new Date("2026-01-01T00:00:00Z"),
      contactInboxes: [sharedContactInbox],
      contact: null,
      assignedUser: null,
      assignedInboxTeam: null,
    }
    const newerDmConversation = {
      id: "conv-dm",
      contactId: "contact-1",
      lastActivityAt: new Date("2026-06-10T00:00:00Z"),
      contactInboxes: [sharedContactInbox],
      contact: null,
      assignedUser: null,
      assignedInboxTeam: null,
    }
    mocks.findManyQuery.mockResolvedValue([
      olderCommentConversation,
      newerDmConversation,
    ])

    await listConversations({ workspaceId: "ws-1" })

    expect(mocks.repo.findLastByConversation).toHaveBeenCalledWith(
      "conv-comment",
      expect.objectContaining({
        sinceTime: olderCommentConversation.lastActivityAt,
      }),
    )
    expect(mocks.repo.findLastByConversation).toHaveBeenCalledWith(
      "conv-dm",
      expect.objectContaining({
        sinceTime: newerDmConversation.lastActivityAt,
      }),
    )
  })

  test("enriches a cursor page with batch message totals and filter summary metadata", async () => {
    const conversation = {
      id: "conv-1",
      contactId: "contact-1",
      lastActivityAt: new Date("2026-01-01T00:00:00Z"),
      contactInboxes: [],
      contact: null,
      assignedUser: null,
      assignedInboxTeam: null,
    }
    const summary = {
      assigneeInboxTeams: [],
      assigneeUsers: [],
      channels: [{ channel: "whatsapp", count: 2 }],
      direct: {
        massiveSysbrazoIncident: 0,
        mine: 1,
        openSysbrazoTicket: 0,
        unassigned: 0,
        unread: 2,
      },
      filteredTotal: 2,
      total: 5,
    }
    mocks.findManyQuery.mockResolvedValue([conversation])
    mocks.getFilterSummary.mockResolvedValue(summary)
    mocks.repo.countByConversationIds.mockResolvedValue({ "conv-1": 7 })

    const response = await listConversations({ workspaceId: "ws-1" })

    expect(mocks.repo.countByConversationIds).toHaveBeenCalledWith({
      conversationIds: ["conv-1"],
      workspaceId: "ws-1",
    })
    expect(response.data[0]?.messageCount).toBe(7)
    expect(response.summary).toEqual(summary)
  })

  test("findConversation anchors sinceTime on the conversation's own lastActivityAt", async () => {
    const conversation = {
      id: "conv-comment",
      workspaceId: "ws-1",
      contactId: "contact-1",
      lastActivityAt: new Date("2026-01-01T00:00:00Z"),
      contactInboxes: [
        {
          id: "ci-1",
          contactId: "contact-1",
          lastMessageAt: new Date("2026-06-10T00:00:00Z"),
        },
      ],
    }
    mocks.findWithFullRelations.mockResolvedValue(conversation)

    mocks.repo.countByConversationIds.mockResolvedValue({ "conv-comment": 4 })

    const response = await findConversation({
      id: "conv-comment",
      workspaceId: "ws-1",
    })

    expect(mocks.repo.findLastByConversation).toHaveBeenCalledWith(
      "conv-comment",
      expect.objectContaining({
        sinceTime: endOfHour(conversation.lastActivityAt),
      }),
    )
    expect(response.data.messageCount).toBe(4)
  })
})

describe("getConversationFilterSummary", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getCurrentUserAndTargetWorkspace.mockResolvedValue(null)
    mocks.getFilterSummary.mockResolvedValue({
      assigneeInboxTeams: [],
      assigneeUsers: [],
      channels: [],
      direct: {
        massiveSysbrazoIncident: 0,
        mine: 0,
        openSysbrazoTicket: 0,
        unassigned: 0,
        unread: 0,
      },
      filteredTotal: 0,
      total: 0,
    })
    mocks.buildConversationFilterSummaryWheres.mockReturnValue({
      assigneeWhere: {},
      baseWhere: {},
      channelWhere: {},
      filteredWhere: {},
      mineWhere: {},
      unassignedWhere: {},
      unreadWhere: {},
    })
  })

  test("authenticates, derives Mías from the member, and returns the service summary", async () => {
    mocks.getCurrentUserAndTargetWorkspace.mockResolvedValue({
      user: { id: "user-1" },
      targetWorkspaceMember: { permissions: [] },
    } as never)
    const summary = {
      assigneeInboxTeams: [],
      assigneeUsers: [],
      channels: [],
      direct: {
        massiveSysbrazoIncident: 0,
        mine: 1,
        openSysbrazoTicket: 0,
        unassigned: 0,
        unread: 2,
      },
      filteredTotal: 3,
      total: 7,
    }
    mocks.getFilterSummary.mockResolvedValue(summary)

    const result = await getConversationFilterSummary({
      workspaceId: "ws-1",
      mineOnly: true,
    })

    expect(mocks.assertCurrentUserCanAccessChatbot).toHaveBeenCalledWith("ws-1")
    expect(mocks.buildConversationFilterSummaryWheres).toHaveBeenCalledWith(
      "ws-1",
      { mineOnly: true },
      expect.objectContaining({ currentUserId: "user-1" }),
    )
    expect(mocks.getFilterSummary).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: "ws-1" }),
    )
    expect(result).toEqual(summary)
  })
})

describe("listConversations / findConversation attachment count", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.createMessageRepository.mockResolvedValue(mocks.repo)
    mocks.repo.countByConversationIds.mockResolvedValue({})
    mocks.repo.findLastByConversation.mockResolvedValue([])
    mocks.getCurrentUserAndTargetWorkspace.mockResolvedValue(null)
    mocks.buildConversationWhere.mockReturnValue({})
    mocks.getFilterSummary.mockResolvedValue({
      assigneeInboxTeams: [],
      assigneeUsers: [],
      channels: [],
      direct: { mine: 0, unassigned: 0, unread: 0 },
      filteredTotal: 0,
      total: 0,
    })
  })

  test("listConversations requests attachmentCountOnly instead of full attachment rows", async () => {
    const conversation = {
      id: "conv-1",
      contactId: "contact-1",
      lastActivityAt: new Date("2026-01-01T00:00:00Z"),
      contactInboxes: [],
      contact: null,
      assignedUser: null,
      assignedInboxTeam: null,
    }
    mocks.findManyQuery.mockResolvedValue([conversation])

    await listConversations({ workspaceId: "ws-1" })

    expect(mocks.repo.findLastByConversation).toHaveBeenCalledWith(
      "conv-1",
      expect.objectContaining({ attachmentCountOnly: true }),
    )
    expect(mocks.repo.findLastByConversation).not.toHaveBeenCalledWith(
      "conv-1",
      expect.objectContaining({ withAttachments: true }),
    )
  })

  test("findConversation requests attachmentCountOnly instead of full attachment rows", async () => {
    const conversation = {
      id: "conv-1",
      workspaceId: "ws-1",
      contactId: "contact-1",
      lastActivityAt: new Date("2026-01-01T00:00:00Z"),
      contactInboxes: [],
    }
    mocks.findWithFullRelations.mockResolvedValue(conversation)

    await findConversation({ id: "conv-1", workspaceId: "ws-1" })

    expect(mocks.repo.findLastByConversation).toHaveBeenCalledWith(
      "conv-1",
      expect.objectContaining({ attachmentCountOnly: true }),
    )
    expect(mocks.repo.findLastByConversation).not.toHaveBeenCalledWith(
      "conv-1",
      expect.objectContaining({ withAttachments: true }),
    )
  })

  test("propagates attachmentCount from the repository into the response", async () => {
    const conversation = {
      id: "conv-1",
      contactId: "contact-1",
      lastActivityAt: new Date("2026-01-01T00:00:00Z"),
      contactInboxes: [],
      contact: null,
      assignedUser: null,
      assignedInboxTeam: null,
    }
    mocks.findManyQuery.mockResolvedValue([conversation])
    mocks.repo.findLastByConversation.mockResolvedValue([
      { id: "msg-1", text: "", attachmentCount: 2, attachments: [] },
    ])

    const result = await listConversations({ workspaceId: "ws-1" })

    expect(result.data[0]?.messages[0]?.attachmentCount).toBe(2)
  })
})
