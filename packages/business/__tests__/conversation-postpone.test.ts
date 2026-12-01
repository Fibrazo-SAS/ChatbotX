import { PgDialect } from "drizzle-orm/pg-core"
import { beforeEach, describe, expect, test, vi } from "vitest"
import {
  postponeConversationForAdvisor,
  reactivateConversationForAdvisor,
  transitionAdvisorAssignment,
} from "../src/conversation/advisor-assignment"
import { conversationService } from "../src/conversation/service"

const mocks = vi.hoisted(() => ({
  members: vi.fn(),
  conversation: vi.fn(),
  team: vi.fn(),
  returning: vi.fn(),
  where: vi.fn(),
  set: vi.fn(),
  update: vi.fn(),
  transaction: vi.fn(),
  committed: vi.fn(),
  select: vi.fn(),
  selectWhere: vi.fn(),
  selectLimit: vi.fn(),
  scanUpdate: vi.fn(),
  scanWhere: vi.fn(),
  scanReturning: vi.fn(),
  invalidate: vi.fn(),
  chat: vi.fn(),
  notify: vi.fn(),
  domain: vi.fn(),
  unassigned: vi.fn(),
  emit: vi.fn(),
  community: vi.fn(),
}))

vi.mock("@chatbotx.io/database/client", async (original) => ({
  ...(await original<typeof import("@chatbotx.io/database/client")>()),
  db: {
    transaction: mocks.transaction,
    query: {
      workspaceMemberModel: { findMany: mocks.members },
      conversationModel: { findFirst: mocks.conversation },
      inboxTeamModel: { findFirst: mocks.team },
    },
    select: mocks.select,
    update: mocks.scanUpdate,
  },
}))
vi.mock("@chatbotx.io/redis", () => ({
  withCache: vi.fn((_key: string, load: () => unknown) => load()),
  invalidateCacheByTags: mocks.invalidate,
}))
vi.mock("@chatbotx.io/worker-config", () => ({
  ChatJobAction: { broadcastEvent: "broadcastEvent" },
  chatQueue: { add: mocks.chat },
  NotificationJobAction: {
    notifyConversationAssigned: "notifyConversationAssigned",
  },
  notificationQueue: { addBulk: mocks.notify },
}))
vi.mock("@chatbotx.io/event-bus", () => ({ emit: mocks.emit }))
vi.mock("@chatbotx.io/events", () => ({
  emitConversationArchived: vi.fn(),
  emitConversationAssigned: mocks.domain,
  emitConversationFollowUp: vi.fn(),
  emitConversationTransferredToBot: vi.fn(),
  emitConversationTransferredToHuman: vi.fn(),
  emitConversationUnassigned: mocks.unassigned,
}))
vi.mock("../src/contact-inbox/service", () => ({ contactInboxService: {} }))
vi.mock("../src/keys", () => ({ isCommunity: mocks.community }))

const member = (userId: string, overrides = {}) => ({
  userId,
  workspaceId: "workspace",
  permissions: { contacts: true },
  user: {
    id: userId,
    name: userId,
    deactivatedAt: null,
    isAnonymous: false,
  },
  ...overrides,
})

const row = {
  id: "chat",
  workspaceId: "workspace",
  contactId: "contact",
  assignedUserId: "me",
  assignedInboxTeamId: null,
  postponedUntil: null,
}

const postpone = {
  workspaceId: "workspace",
  conversationId: "chat",
  actorUserId: "me",
  hours: 4 as const,
  expectedAssignedUserId: "me",
  expectedAssignedInboxTeamId: null,
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.community.mockReturnValue(false)
  mocks.members.mockResolvedValue([member("me")])
  mocks.conversation.mockResolvedValue({ ...row })
  mocks.team.mockResolvedValue({ id: "team", workspaceId: "workspace" })
  mocks.returning.mockResolvedValue([{ ...row, postponedUntil: new Date() }])
  mocks.where.mockReturnValue({ returning: mocks.returning })
  mocks.set.mockReturnValue({ where: mocks.where })
  mocks.update.mockReturnValue({ set: mocks.set })
  mocks.transaction.mockImplementation(async (callback) => {
    const result = await callback({
      query: {
        workspaceMemberModel: { findMany: mocks.members },
        conversationModel: { findFirst: mocks.conversation },
        inboxTeamModel: { findFirst: mocks.team },
      },
      update: mocks.update,
    })
    mocks.committed()
    return result
  })
  mocks.selectLimit.mockResolvedValue([])
  mocks.selectWhere.mockReturnValue({ limit: mocks.selectLimit })
  mocks.select.mockReturnValue({
    from: () => ({ where: mocks.selectWhere }),
  })
  mocks.scanReturning.mockResolvedValue([])
  mocks.scanWhere.mockReturnValue({ returning: mocks.scanReturning })
  mocks.scanUpdate.mockReturnValue({ set: () => ({ where: mocks.scanWhere }) })
  mocks.invalidate.mockResolvedValue(undefined)
  mocks.chat.mockResolvedValue(undefined)
  mocks.notify.mockResolvedValue(undefined)
  mocks.domain.mockResolvedValue(undefined)
  mocks.unassigned.mockResolvedValue(undefined)
  mocks.emit.mockResolvedValue(undefined)
})

describe("postpone transition", () => {
  test("sets the due time for the current owner and clears the previous value in the predicate", async () => {
    const now = new Date("2026-11-25T12:00:00.000Z")
    await postponeConversationForAdvisor({ ...postpone, now })

    expect(mocks.set).toHaveBeenCalledWith({
      postponedUntil: new Date("2026-11-25T16:00:00.000Z"),
    })
    const query = new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0])
    expect(query.sql).toContain('"workspaceId"')
    expect(query.sql).toContain('"id"')
    expect(query.sql).toContain('"assignedUserId"')
    expect(query.sql).toContain('"postponedUntil"')
    expect(query.params).toContain("workspace")
    expect(query.params).toContain("chat")
    expect(query.params).toContain("me")
  })

  test.each([
    1, 4, 8, 12,
  ] as const)("postpones an unassigned conversation for %s hours without assigning it", async (hours) => {
    const now = new Date("2026-11-25T12:00:00.000Z")
    mocks.conversation.mockResolvedValue({ ...row, assignedUserId: null })
    mocks.returning.mockResolvedValue([
      {
        ...row,
        assignedUserId: null,
        postponedUntil: new Date(now.getTime() + hours * 3_600_000),
      },
    ])

    const result = await postponeConversationForAdvisor({
      ...postpone,
      hours,
      now,
      expectedAssignedUserId: null,
    })

    expect(result.assignedUserId).toBeNull()
    expect(mocks.set).toHaveBeenCalledWith({
      postponedUntil: new Date(now.getTime() + hours * 3_600_000),
    })
    const query = new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0])
    expect(query.sql.toLowerCase()).toContain('"assigneduserid" is null')
    expect(query.sql.toLowerCase()).toContain('"assignedinboxteamid" is null')
    expect(query.params).toContain("workspace")
  })

  test("rejects unassigned postponements for assigned-only advisors and queued chats", async () => {
    mocks.members.mockResolvedValue([
      member("me", { permissions: { onlyAssignedContacts: true } }),
    ])
    mocks.conversation.mockResolvedValue({ ...row, assignedUserId: null })
    await expect(
      postponeConversationForAdvisor({
        ...postpone,
        expectedAssignedUserId: null,
      }),
    ).rejects.toMatchObject({ httpStatusCode: 409 })

    mocks.members.mockResolvedValue([member("me")])
    mocks.conversation.mockResolvedValue({
      ...row,
      assignedUserId: null,
      assignedInboxTeamId: "team",
    })
    await expect(
      postponeConversationForAdvisor({
        ...postpone,
        expectedAssignedUserId: null,
        expectedAssignedInboxTeamId: "team",
      }),
    ).rejects.toMatchObject({ httpStatusCode: 409 })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  test("rejects a concurrent assignment during unassigned postponement", async () => {
    mocks.conversation.mockResolvedValue({ ...row, assignedUserId: null })
    mocks.returning.mockResolvedValue([])
    await expect(
      postponeConversationForAdvisor({
        ...postpone,
        expectedAssignedUserId: null,
      }),
    ).rejects.toMatchObject({ httpStatusCode: 409 })
  })

  test("accepts a past postpone but rejects another owner and an active postpone", async () => {
    await expect(
      postponeConversationForAdvisor({ ...postpone, hours: 1 }),
    ).resolves.toBeDefined()

    mocks.conversation.mockResolvedValue({ ...row, assignedUserId: "other" })
    await expect(
      postponeConversationForAdvisor({ ...postpone, hours: 1 }),
    ).rejects.toMatchObject({ httpStatusCode: 409 })

    mocks.conversation.mockResolvedValue({
      ...row,
      postponedUntil: new Date("2026-11-26T00:00:00.000Z"),
    })
    await expect(
      postponeConversationForAdvisor({
        ...postpone,
        now: new Date("2026-11-25T12:00:00.000Z"),
      }),
    ).rejects.toMatchObject({ httpStatusCode: 409 })
  })

  test("rejects an actor that is not an eligible workspace advisor", async () => {
    mocks.members.mockResolvedValue([member("me", { permissions: {} })])
    await expect(
      postponeConversationForAdvisor({ ...postpone, hours: 1 }),
    ).rejects.toMatchObject({ httpStatusCode: 403 })
    expect(mocks.update).not.toHaveBeenCalled()
  })
})

describe("reactivate transition", () => {
  const expectedPostponedUntil = new Date("2026-11-25T16:00:00.000Z")

  test("clears the exact postponement that the advisor reviewed", async () => {
    mocks.conversation.mockResolvedValue({
      ...row,
      postponedUntil: expectedPostponedUntil,
    })
    mocks.returning.mockResolvedValue([{ ...row, postponedUntil: null }])

    await reactivateConversationForAdvisor({
      workspaceId: "workspace",
      conversationId: "chat",
      actorUserId: "me",
      expectedAssignedUserId: "me",
      expectedAssignedInboxTeamId: null,
      expectedPostponedUntil,
    })

    expect(mocks.set).toHaveBeenCalledWith({ postponedUntil: null })
    const query = new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0])
    expect(query.sql).toContain('"postponedUntil"')
    expect(query.params).toContain(expectedPostponedUntil.toISOString())
  })

  test("reactivates an unassigned conversation without changing its assignment", async () => {
    mocks.conversation.mockResolvedValue({
      ...row,
      assignedUserId: null,
      postponedUntil: expectedPostponedUntil,
    })
    mocks.returning.mockResolvedValue([
      { ...row, assignedUserId: null, postponedUntil: null },
    ])

    await reactivateConversationForAdvisor({
      workspaceId: "workspace",
      conversationId: "chat",
      actorUserId: "me",
      expectedAssignedUserId: null,
      expectedAssignedInboxTeamId: null,
      expectedPostponedUntil,
    })

    expect(mocks.set).toHaveBeenCalledWith({ postponedUntil: null })
    const query = new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0])
    expect(query.sql.toLowerCase()).toContain('"assigneduserid" is null')
    expect(query.sql.toLowerCase()).toContain('"assignedinboxteamid" is null')
    expect(query.params).toContain(expectedPostponedUntil.toISOString())
  })

  test("rejects reactivation of an unassigned chat by an assigned-only advisor", async () => {
    mocks.members.mockResolvedValue([
      member("me", { permissions: { onlyAssignedContacts: true } }),
    ])
    mocks.conversation.mockResolvedValue({
      ...row,
      assignedUserId: null,
      postponedUntil: expectedPostponedUntil,
    })

    await expect(
      reactivateConversationForAdvisor({
        workspaceId: "workspace",
        conversationId: "chat",
        actorUserId: "me",
        expectedAssignedUserId: null,
        expectedAssignedInboxTeamId: null,
        expectedPostponedUntil,
      }),
    ).rejects.toMatchObject({ httpStatusCode: 409 })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  test("rejects a stale postpone or another owner", async () => {
    mocks.conversation.mockResolvedValue({
      ...row,
      postponedUntil: new Date("2026-11-25T17:00:00.000Z"),
    })
    await expect(
      reactivateConversationForAdvisor({
        workspaceId: "workspace",
        conversationId: "chat",
        actorUserId: "me",
        expectedAssignedUserId: "me",
        expectedAssignedInboxTeamId: null,
        expectedPostponedUntil,
      }),
    ).rejects.toMatchObject({ httpStatusCode: 409 })

    mocks.conversation.mockResolvedValue({
      ...row,
      assignedUserId: "other",
      postponedUntil: expectedPostponedUntil,
    })
    await expect(
      reactivateConversationForAdvisor({
        workspaceId: "workspace",
        conversationId: "chat",
        actorUserId: "me",
        expectedAssignedUserId: "me",
        expectedAssignedInboxTeamId: null,
        expectedPostponedUntil,
      }),
    ).rejects.toMatchObject({ httpStatusCode: 409 })
    expect(mocks.update).not.toHaveBeenCalled()
  })
})

describe("release and queue transitions", () => {
  test("release clears both assignment fields and the postpone", async () => {
    mocks.returning.mockResolvedValue([
      { ...row, assignedUserId: null, assignedInboxTeamId: null },
    ])
    await transitionAdvisorAssignment({
      workspaceId: "workspace",
      conversationId: "chat",
      actorUserId: "me",
      expectedAssignedUserId: "me",
      expectedAssignedInboxTeamId: null,
      kind: "release",
    })
    expect(mocks.set).toHaveBeenCalledWith({
      assignedUserId: null,
      assignedInboxTeamId: null,
      postponedUntil: null,
      humanAttentionWaiting: true,
    })
  })

  test("queue validates the workspace team and assigns it", async () => {
    mocks.returning.mockResolvedValue([
      { ...row, assignedUserId: null, assignedInboxTeamId: "team" },
    ])
    await transitionAdvisorAssignment({
      workspaceId: "workspace",
      conversationId: "chat",
      actorUserId: "me",
      inboxTeamId: "team",
      expectedAssignedUserId: "me",
      expectedAssignedInboxTeamId: null,
      kind: "queue",
    })
    expect(mocks.team).toHaveBeenCalledWith({
      where: { id: "team", workspaceId: "workspace" },
    })
    expect(mocks.set).toHaveBeenCalledWith({
      assignedUserId: null,
      assignedInboxTeamId: "team",
      postponedUntil: null,
      humanAttentionWaiting: true,
    })
  })

  test("queue rejects a team outside the workspace", async () => {
    mocks.team.mockResolvedValue(undefined)
    await expect(
      transitionAdvisorAssignment({
        workspaceId: "workspace",
        conversationId: "chat",
        actorUserId: "me",
        inboxTeamId: "other-team",
        expectedAssignedUserId: "me",
        expectedAssignedInboxTeamId: null,
        kind: "queue",
      }),
    ).rejects.toMatchObject({ httpStatusCode: 404 })
    expect(mocks.update).not.toHaveBeenCalled()
  })
})

describe("due postpone scan", () => {
  test("clears due rows and broadcasts the reopened conversations", async () => {
    mocks.selectLimit
      .mockResolvedValueOnce([
        { id: "chat", workspaceId: "workspace" },
        { id: "chat-2", workspaceId: "workspace" },
      ])
      .mockResolvedValueOnce([])
    mocks.scanReturning.mockResolvedValue([{ id: "chat" }, { id: "chat-2" }])

    const result = await conversationService.endDuePostponements({
      now: new Date("2026-11-25T12:00:00.000Z"),
    })

    expect(result).toEqual({ processed: 2 })
    expect(mocks.scanUpdate).toHaveBeenCalled()
    expect(mocks.invalidate).toHaveBeenCalled()
    const broadcast = mocks.chat.mock.calls.find(
      (call) => call[1]?.data?.event?.eventType === "conversationUpdated",
    )
    expect(broadcast?.[1].data.event.data).toEqual({
      conversationIds: ["chat", "chat-2"],
      changes: { postponedUntil: null },
    })
  })

  test("does nothing when no postpone is due and when the conditional clear loses", async () => {
    expect(
      await conversationService.endDuePostponements({
        now: new Date("2026-11-25T12:00:00.000Z"),
      }),
    ).toEqual({ processed: 0 })
    expect(mocks.scanUpdate).not.toHaveBeenCalled()

    mocks.selectLimit.mockResolvedValueOnce([
      { id: "chat", workspaceId: "workspace" },
    ])
    mocks.scanReturning.mockResolvedValueOnce([])
    expect(
      await conversationService.endDuePostponements({
        now: new Date("2026-11-25T12:00:00.000Z"),
      }),
    ).toEqual({ processed: 0 })
    expect(mocks.chat).not.toHaveBeenCalled()
  })
})
