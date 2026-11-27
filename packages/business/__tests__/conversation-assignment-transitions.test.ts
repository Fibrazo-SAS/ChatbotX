import { PgDialect } from "drizzle-orm/pg-core"
import { beforeEach, describe, expect, test, vi } from "vitest"
import {
  listTransferAdvisors,
  transitionAdvisorAssignment,
} from "../src/conversation/advisor-assignment"
import { conversationService } from "../src/conversation/service"

const mocks = vi.hoisted(() => ({
  members: vi.fn(),
  conversation: vi.fn(),
  returning: vi.fn(),
  where: vi.fn(),
  set: vi.fn(),
  update: vi.fn(),
  transaction: vi.fn(),
  committed: vi.fn(),
  select: vi.fn(),
  countWhere: vi.fn(),
  count: vi.fn(),
  findMany: vi.fn(),
  groupBy: vi.fn(),
  invalidate: vi.fn(),
  chat: vi.fn(),
  notify: vi.fn(),
  domain: vi.fn(),
  emit: vi.fn(),
  community: vi.fn(),
}))
vi.mock("@chatbotx.io/database/client", async (original) => ({
  ...(await original<typeof import("@chatbotx.io/database/client")>()),
  db: {
    transaction: mocks.transaction,
    update: mocks.update,
    query: {
      workspaceMemberModel: { findMany: mocks.members },
      conversationModel: {
        findFirst: mocks.conversation,
        findMany: mocks.findMany,
      },
    },
    $count: mocks.count,
    select: mocks.select,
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
  emitConversationUnassigned: vi.fn(),
}))
vi.mock("../src/contact-inbox/service", () => ({ contactInboxService: {} }))
vi.mock("../src/keys", () => ({ isCommunity: mocks.community }))

const member = (userId: string, overrides = {}) => ({
  userId,
  workspaceId: "workspace",
  permissions: { contacts: true },
  user: {
    id: userId,
    name: userId === "me" ? "Me" : "Other advisor",
    deactivatedAt: null,
    isAnonymous: false,
  },
  ...overrides,
})
const row = {
  id: "chat",
  workspaceId: "workspace",
  contactId: "contact",
  assignedUserId: "other",
  assignedInboxTeamId: null,
}
const transfer = {
  workspaceId: "workspace",
  conversationId: "chat",
  actorUserId: "me",
  recipientUserId: "other",
}
const take = {
  workspaceId: "workspace",
  conversationId: "chat",
  actorUserId: "me",
  expectedAssignedUserId: "other",
  expectedAssignedInboxTeamId: null,
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.community.mockReturnValue(false)
  mocks.members.mockResolvedValue([member("me"), member("other")])
  mocks.conversation.mockResolvedValue({ ...row, assignedUserId: "me" })
  mocks.returning.mockResolvedValue([row])
  mocks.where.mockReturnValue({ returning: mocks.returning })
  mocks.set.mockReturnValue({ where: mocks.where })
  mocks.update.mockReturnValue({ set: mocks.set })
  mocks.transaction.mockImplementation(async (callback) => {
    const result = await callback({
      query: {
        workspaceMemberModel: { findMany: mocks.members },
        conversationModel: { findFirst: mocks.conversation },
      },
      update: mocks.update,
    })
    mocks.committed()
    return result
  })
  mocks.countWhere.mockReturnValue({ groupBy: mocks.groupBy })
  mocks.select.mockReturnValue({ from: () => ({ where: mocks.countWhere }) })
  mocks.groupBy.mockResolvedValue([{ userId: "other", count: 5 }])
  mocks.findMany.mockResolvedValue([])
  mocks.count.mockResolvedValue(0)
  mocks.invalidate.mockResolvedValue(undefined)
  mocks.chat.mockResolvedValue(undefined)
  mocks.notify.mockResolvedValue(undefined)
  mocks.domain.mockResolvedValue(undefined)
})

describe("advisor workload", () => {
  test("returns eligible workspace members and actual non-archived counts including zero", async () => {
    mocks.members.mockResolvedValue([
      member("me"),
      member("other"),
      member("zero"),
      member("disabled", { user: { deactivatedAt: new Date() } }),
      member("anonymous", { user: { isAnonymous: true } }),
      member("no-access", { permissions: {} }),
    ])
    expect(
      await listTransferAdvisors({
        workspaceId: "workspace",
        excludeUserId: "me",
      }),
    ).toEqual([
      { userId: "other", name: "Other advisor", assignedChatCount: 5 },
      { userId: "zero", name: "Other advisor", assignedChatCount: 0 },
    ])
    expect(mocks.members).toHaveBeenCalledWith({
      where: { workspaceId: "workspace" },
      with: { user: true },
    })
    const query = new PgDialect().sqlToQuery(mocks.countWhere.mock.calls[0][0])
    expect(query.sql).toContain('"workspaceId"')
    expect(query.sql).toContain('"archivedAt" is null')
    expect(query.params).toEqual(["workspace", "other", "zero"])
  })

  test("requires caller inbox access and skips aggregates when no recipients qualify", async () => {
    mocks.members.mockResolvedValue([member("me")])
    expect(
      await listTransferAdvisors({
        workspaceId: "workspace",
        excludeUserId: "me",
      }),
    ).toEqual([])
    expect(mocks.select).not.toHaveBeenCalled()
    mocks.members.mockResolvedValue([])
    await expect(
      listTransferAdvisors({ workspaceId: "workspace", excludeUserId: "me" }),
    ).rejects.toMatchObject({ httpStatusCode: 403 })
  })

  test("keeps community edition membership normalization", async () => {
    mocks.community.mockReturnValue(true)
    mocks.members.mockResolvedValue([
      member("me", { permissions: {} }),
      member("other", { permissions: {} }),
    ])
    expect(
      await listTransferAdvisors({
        workspaceId: "workspace",
        excludeUserId: "me",
      }),
    ).toHaveLength(1)
  })
})

describe("conditional advisor transitions", () => {
  test("updates exactly one conversation with workspace and both ownership predicates", async () => {
    expect(
      await transitionAdvisorAssignment({ ...transfer, kind: "transfer" }),
    ).toEqual(row)
    const query = new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0])
    expect(query.sql).toContain('"workspaceId"')
    expect(query.sql).toContain('"id"')
    expect(query.sql).toContain('"assignedUserId"')
    expect(query.sql).toContain('"assignedInboxTeamId" is null')
    expect(query.params).toEqual(["workspace", "chat", "me"])
    expect(mocks.set).toHaveBeenCalledWith({
      assignedUserId: "other",
      assignedInboxTeamId: null,
      postponedUntil: null,
      humanAttentionWaiting: false,
    })
    expect(mocks.update).toHaveBeenCalledOnce()
  })

  test("rejects self-transfer, missing members, inactive recipients and another owner's chat", async () => {
    await expect(
      transitionAdvisorAssignment({
        ...transfer,
        kind: "transfer",
        recipientUserId: "me",
      }),
    ).rejects.toMatchObject({ httpStatusCode: 400 })
    mocks.members.mockResolvedValue([member("me")])
    await expect(
      transitionAdvisorAssignment({ ...transfer, kind: "transfer" }),
    ).rejects.toMatchObject({ httpStatusCode: 403 })
    mocks.members.mockResolvedValue([
      member("me"),
      member("other", { user: { deactivatedAt: new Date() } }),
    ])
    await expect(
      transitionAdvisorAssignment({ ...transfer, kind: "transfer" }),
    ).rejects.toMatchObject({ httpStatusCode: 403 })
    mocks.members.mockResolvedValue([member("me"), member("other")])
    mocks.conversation.mockResolvedValue(row)
    await expect(
      transitionAdvisorAssignment({ ...transfer, kind: "transfer" }),
    ).rejects.toMatchObject({ httpStatusCode: 409 })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  test("rejects missing conversations and a lost conditional update", async () => {
    mocks.conversation.mockResolvedValueOnce(undefined)
    await expect(
      transitionAdvisorAssignment({ ...transfer, kind: "transfer" }),
    ).rejects.toMatchObject({ httpStatusCode: 404 })
    mocks.returning.mockResolvedValue([])
    await expect(
      transitionAdvisorAssignment({ ...transfer, kind: "transfer" }),
    ).rejects.toMatchObject({ httpStatusCode: 409 })
  })

  test.each([
    { expectedAssignedUserId: "other", expectedAssignedInboxTeamId: null },
    { expectedAssignedUserId: null, expectedAssignedInboxTeamId: "team" },
    { expectedAssignedUserId: null, expectedAssignedInboxTeamId: null },
  ])("takes the exact reviewed user/team/unassigned state: $expectedAssignedUserId/$expectedAssignedInboxTeamId", async (expected) => {
    mocks.conversation.mockResolvedValue({
      ...row,
      assignedUserId: expected.expectedAssignedUserId,
      assignedInboxTeamId: expected.expectedAssignedInboxTeamId,
    })
    mocks.returning.mockResolvedValue([{ ...row, assignedUserId: "me" }])
    await transitionAdvisorAssignment({ ...take, ...expected, kind: "take" })
    expect(mocks.set).toHaveBeenCalledWith({
      assignedUserId: "me",
      assignedInboxTeamId: null,
      postponedUntil: null,
      humanAttentionWaiting: false,
    })
    const query = new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0])
    expect(query.params).toContain("workspace")
    expect(query.params).toContain("chat")
    expect(query.sql).toContain('"assignedInboxTeamId"')
  })

  test("preserves the source queue when an advisor takes a waiting conversation", async () => {
    mocks.conversation.mockResolvedValue({
      ...row,
      assignedUserId: null,
      assignedInboxTeamId: "team-1",
      humanAttentionWaiting: true,
    })
    mocks.returning.mockResolvedValue([
      { ...row, assignedUserId: "me", humanAttentionWaiting: false },
    ])

    await transitionAdvisorAssignment({
      ...take,
      expectedAssignedUserId: null,
      expectedAssignedInboxTeamId: "team-1",
      kind: "take",
    })

    expect(mocks.set).toHaveBeenCalledWith({
      assignedUserId: "me",
      assignedInboxTeamId: null,
      postponedUntil: null,
      humanAttentionQueueTeamId: "team-1",
      humanAttentionWaiting: false,
    })
  })

  test("rejects stale takes and already-owned chats", async () => {
    await expect(
      transitionAdvisorAssignment({ ...take, kind: "take" }),
    ).rejects.toMatchObject({ httpStatusCode: 409 })
    mocks.conversation.mockResolvedValue({
      ...row,
      assignedInboxTeamId: "new-team",
    })
    await expect(
      transitionAdvisorAssignment({ ...take, kind: "take" }),
    ).rejects.toMatchObject({ httpStatusCode: 409 })
    expect(mocks.update).not.toHaveBeenCalled()
  })
})

describe("explicit human handoff", () => {
  const request = {
    workspaceId: "workspace",
    conversationId: "chat",
    contactId: "contact",
  }

  test("atomically records waiting only without an agent, preserving the team and a pre-existing bot pause", async () => {
    await expect(
      conversationService.requestHumanHandoff(request),
    ).resolves.toBe(true)
    const values = mocks.set.mock.calls[0][0]
    expect(values.botEnabled).toBe(false)
    expect(values).not.toHaveProperty("assignedInboxTeamId")
    const dialect = new PgDialect()
    expect(dialect.sqlToQuery(values.humanAttentionWaiting).sql).toContain(
      'case when "Conversation"."assignedUserId" is null then true',
    )
    expect(dialect.sqlToQuery(values.botResumeAt).sql).toContain(
      'else "Conversation"."botResumeAt" end',
    )
    const query = dialect.sqlToQuery(mocks.where.mock.calls[0][0])
    expect(query.params).toEqual(
      expect.arrayContaining(["workspace", "chat", "contact"]),
    )
    expect(query.sql).toContain('"humanAttentionWaiting" is distinct from true')
    expect(query.sql).toContain('"assignedUserId" is null')
  })

  test("an already-recorded handoff has no publication side effects", async () => {
    mocks.returning.mockResolvedValueOnce([])
    await expect(
      conversationService.requestHumanHandoff(request),
    ).resolves.toBe(false)
    expect(mocks.invalidate).not.toHaveBeenCalled()
    expect(mocks.chat).not.toHaveBeenCalled()
  })

  test("persistence failure propagates without publishing", async () => {
    mocks.returning.mockRejectedValueOnce(new Error("database offline"))
    await expect(
      conversationService.requestHumanHandoff(request),
    ).rejects.toThrow("database offline")
    expect(mocks.chat).not.toHaveBeenCalled()
    expect(mocks.emit).not.toHaveBeenCalled()
  })

  test("cache failure does not skip the committed transition's realtime publication", async () => {
    mocks.invalidate.mockRejectedValueOnce(new Error("cache offline"))
    await expect(
      conversationService.requestHumanHandoff(request),
    ).resolves.toBe(true)
    expect(mocks.chat).toHaveBeenCalledOnce()
  })

  test("generic bot disable does not record a human request", async () => {
    mocks.where.mockResolvedValueOnce(undefined)
    await conversationService.disableBotState({
      workspaceId: "workspace",
      conversations: [{ id: "chat", contactId: "contact" }],
      triggerContext: {
        triggerSource: "worker",
        triggerHandler: "pause",
        triggerType: "flow_action",
      },
    })
    expect(mocks.set.mock.calls[0][0]).not.toHaveProperty(
      "humanAttentionWaiting",
    )
  })

  test("assigning an agent clears known waiting atomically and scopes the update", async () => {
    await conversationService.updateAssignment({
      workspaceId: "workspace",
      conversations: [{ id: "chat", contactId: "contact" }],
      assignedUserId: "me",
      assignedInboxTeamId: null,
      triggerContext: {
        triggerSource: "worker",
        triggerHandler: "assignment",
        triggerType: "flow_action",
      },
    })
    const dialect = new PgDialect()
    expect(
      dialect.sqlToQuery(mocks.set.mock.calls[0][0].humanAttentionWaiting).sql,
    ).toContain('then false else "Conversation"."humanAttentionWaiting"')
    const query = dialect.sqlToQuery(mocks.where.mock.calls[0][0])
    expect(query.params).toEqual(expect.arrayContaining(["workspace", "chat"]))
  })

  test.each([
    null,
    "team",
  ])("assigning team %s without a human request does not infer demand", async (assignedInboxTeamId) => {
    await conversationService.updateAssignment({
      workspaceId: "workspace",
      conversations: [{ id: "chat", contactId: "contact" }],
      assignedUserId: null,
      assignedInboxTeamId,
      triggerContext: {
        triggerSource: "worker",
        triggerHandler: "assignment",
        triggerType: "flow_action",
      },
    })
    expect(mocks.set.mock.calls[0][0]).not.toHaveProperty(
      "humanAttentionWaiting",
    )
  })

  test("an assignment matching no workspace rows publishes nothing", async () => {
    mocks.returning.mockResolvedValueOnce([])
    await conversationService.updateAssignment({
      workspaceId: "workspace",
      conversations: [{ id: "chat", contactId: "contact" }],
      assignedUserId: "me",
      assignedInboxTeamId: null,
      triggerContext: {
        triggerSource: "worker",
        triggerHandler: "assignment",
        triggerType: "flow_action",
      },
    })
    expect(mocks.invalidate).not.toHaveBeenCalled()
    expect(mocks.chat).not.toHaveBeenCalled()
    expect(mocks.domain).not.toHaveBeenCalled()
  })

  test("returning to bot explicitly preserves waiting until a cancellation rule is approved", async () => {
    mocks.where.mockResolvedValueOnce(undefined)
    await conversationService.enableBotState({
      workspaceId: "workspace",
      conversations: [{ id: "chat", contactId: "contact" }],
      triggerContext: {
        triggerSource: "worker",
        triggerHandler: "returnToBot",
        triggerType: "trigger_action",
      },
    })
    expect(mocks.set.mock.calls[0][0]).toEqual({
      botEnabled: true,
      botResumeAt: null,
    })
  })

  test("automatic bot reactivation does not alter unresolved waiting state", async () => {
    mocks.where.mockResolvedValueOnce(undefined)
    await conversationService.ensureActive({
      id: "chat",
      workspaceId: "workspace",
      contactId: "contact",
      botEnabled: false,
      botResumeAt: new Date(0),
    })
    expect(mocks.set.mock.calls[0][0]).not.toHaveProperty(
      "humanAttentionWaiting",
    )
  })

  test("explicit trigger transfer publishes only when the scoped transition changes", async () => {
    const input = {
      workspaceId: "workspace",
      conversation: { id: "chat", contactId: "contact" },
      triggerContext: {
        triggerSource: "worker",
        triggerHandler: "trigger",
        triggerType: "trigger_action",
      },
    }
    mocks.returning.mockResolvedValueOnce([row]).mockResolvedValueOnce([])
    await conversationService.transferToHuman(input)
    await conversationService.transferToHuman(input)
    expect(mocks.emit).toHaveBeenCalledOnce()
    expect(mocks.emit).toHaveBeenCalledWith(
      "analytics:dashboard",
      expect.objectContaining({
        workspaceId: "workspace",
        conversationId: "chat",
      }),
    )
  })
})

describe("independent human waiting reads", () => {
  test("lists and counts the same active explicit demand without changing existing summary filters", async () => {
    const query = {
      workspaceId: "workspace",
      assignedInboxTeamId: null,
      now: new Date("2026-11-26T12:00:00.000Z"),
      where: { contact: { blockedAt: { isNull: true } } },
    }
    mocks.findMany.mockResolvedValueOnce([row])
    mocks.count.mockResolvedValueOnce(1)
    expect(
      await conversationService.findHumanAttentionWaiting({
        ...query,
        limit: 20,
        orderBy: { id: "desc" },
        with: { contact: true },
      }),
    ).toEqual([row])
    expect(await conversationService.countHumanAttentionWaiting(query)).toBe(1)
    const list = mocks.findMany.mock.calls[0][0]
    expect(list).toMatchObject({
      limit: 20,
      orderBy: { id: "desc" },
      with: { contact: true },
      where: {
        AND: [
          expect.objectContaining({
            workspaceId: "workspace",
            humanAttentionWaiting: true,
            archivedAt: { isNull: true },
            assignedUserId: { isNull: true },
            assignedInboxTeamId: { isNull: true },
          }),
          query.where,
        ],
      },
    })
    const sqlQuery = new PgDialect().sqlToQuery(mocks.count.mock.calls[0][1])
    expect(sqlQuery.params).toContain("workspace")
    expect(sqlQuery.params).toContain(true)
    expect(sqlQuery.sql).toContain('"archivedAt" is null')
    expect(sqlQuery.sql).toContain('"postponedUntil" <=')
    expect(sqlQuery.sql).toContain('"blockedAt" is null')
    expect(sqlQuery.sql).not.toContain('"botEnabled"')
  })
})

describe("post-commit assignment publication", () => {
  test("publishes ownership, domain event and push only after commit", async () => {
    await conversationService.transferToAdvisor(transfer)
    expect(mocks.committed.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.chat.mock.invocationCallOrder[0],
    )
    expect(mocks.domain).toHaveBeenCalledWith(
      "workspace",
      "contact",
      "chat",
      "other",
      "me",
    )
    expect(mocks.chat.mock.calls[1][1].data.event.data).toMatchObject({
      conversationIds: ["chat"],
      assignedUserId: "other",
      assignedBy: "me",
      assignmentKind: "transfer",
      eventId: expect.any(String),
    })
    expect(mocks.notify).toHaveBeenCalledOnce()
  })

  test("does not publish on conflict or commit failure", async () => {
    mocks.returning.mockResolvedValueOnce([])
    await expect(
      conversationService.transferToAdvisor(transfer),
    ).rejects.toMatchObject({ httpStatusCode: 409 })
    mocks.transaction.mockRejectedValueOnce(new Error("commit failed"))
    await expect(
      conversationService.transferToAdvisor(transfer),
    ).rejects.toThrow("commit failed")
    expect(mocks.chat).not.toHaveBeenCalled()
    expect(mocks.notify).not.toHaveBeenCalled()
  })

  test("allows repeated legitimate transfer notifications and does not fail committed transfers on push failure", async () => {
    mocks.notify.mockRejectedValueOnce(new Error("offline"))
    await conversationService.transferToAdvisor(transfer)
    await conversationService.transferToAdvisor(transfer)
    const first = mocks.notify.mock.calls[0][0][0].opts.jobId
    const second = mocks.notify.mock.calls[1][0][0].opts.jobId
    expect(first).not.toBe(second)
    expect(mocks.domain).toHaveBeenCalledTimes(2)
  })

  test("isolates cache failure from the other post-commit sinks", async () => {
    mocks.invalidate.mockRejectedValueOnce(new Error("cache offline"))
    await conversationService.transferToAdvisor(transfer)
    expect(mocks.chat).toHaveBeenCalledTimes(2)
    expect(mocks.notify).toHaveBeenCalledOnce()
    expect(mocks.domain).toHaveBeenCalledOnce()
  })

  test("a duplicate conditional transfer publishes only the winning transition", async () => {
    mocks.returning.mockResolvedValueOnce([row]).mockResolvedValueOnce([])
    await conversationService.transferToAdvisor(transfer)
    await expect(
      conversationService.transferToAdvisor(transfer),
    ).rejects.toMatchObject({ httpStatusCode: 409 })
    expect(mocks.notify).toHaveBeenCalledOnce()
    expect(mocks.domain).toHaveBeenCalledOnce()
  })

  test("taking does not notify the current advisor", async () => {
    mocks.conversation.mockResolvedValue(row)
    mocks.returning.mockResolvedValue([{ ...row, assignedUserId: "me" }])
    await conversationService.takeForAdvisor(take)
    expect(mocks.notify).not.toHaveBeenCalled()
    expect(mocks.domain).toHaveBeenCalledWith(
      "workspace",
      "contact",
      "chat",
      "me",
      "me",
    )
  })
})
