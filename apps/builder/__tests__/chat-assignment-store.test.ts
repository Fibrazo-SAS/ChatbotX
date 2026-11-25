import { beforeEach, describe, expect, test, vi } from "vitest"
import {
  type ChatStore,
  createChatStore,
} from "../src/features/chat/store/chat-store"

const { findConversation } = vi.hoisted(() => ({
  findConversation: vi.fn(),
}))

vi.mock("@/lib/orpc/orpc", () => ({
  client: {
    conversationsAPI: {
      findConversationAuthenticatedAPI: findConversation,
    },
  },
}))

vi.mock("ky", () => ({
  default: { get: vi.fn(), post: vi.fn() },
}))

const makeConversation = (id: string, assignedUserId: string | null = "me") =>
  ({
    id,
    workspaceId: "workspace",
    contactId: `contact-${id}`,
    assignedUserId,
    assignedInboxTeamId: null,
    assignedUser: null,
    assignedInboxTeam: null,
    messages: [],
  }) as unknown as ChatStore["conversations"][number]

const takeover = {
  conversationIds: ["source"],
  assignedUserId: "other",
  assignedInboxTeamId: null,
  assignedBy: "other",
  currentUserId: "me",
}

const makeStore = () => {
  const store = createChatStore()
  store.setState({
    conversations: [makeConversation("source"), makeConversation("unrelated")],
    activeConversationId: "source",
    refreshConversationSummary: vi.fn(),
  })
  return store
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe("chat store realtime assignment", () => {
  test("atomically updates ownership and records a notice from the previous owner", () => {
    const store = makeStore()
    const before = store.getState().conversations
    store.setState({ assignmentNotices: { unrelated: "someone" } })
    const listener = vi.fn()
    store.subscribe(listener)

    store.getState().applyConversationAssignment(takeover)

    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener.mock.calls[0][0]).toMatchObject({
      conversations: [
        { id: "source", assignedUserId: "other", assignedInboxTeamId: null },
        { id: "unrelated", assignedUserId: "me" },
      ],
      assignmentNotices: { source: "other", unrelated: "someone" },
    })
    expect(before[0].assignedUserId).toBe("me")
    expect(store.getState().conversations[1]).toBe(before[1])
  })

  test("preserves an existing notice for duplicate events, including legacy duplicates", () => {
    const store = makeStore()
    store.getState().applyConversationAssignment(takeover)

    store.getState().applyConversationAssignment(takeover)
    store.getState().applyConversationAssignment({
      ...takeover,
      assignedBy: undefined,
    })

    expect(store.getState().assignmentNotices).toEqual({ source: "other" })
  })

  test.each([
    "me",
    "manager",
    null,
    undefined,
  ])("updates ownership without inventing a takeover when actor is %s", (assignedBy) => {
    const store = makeStore()

    store.getState().applyConversationAssignment({ ...takeover, assignedBy })

    expect(store.getState().conversations[0].assignedUserId).toBe("other")
    expect(store.getState().assignmentNotices).toEqual({})
  })

  test("only records notices for loaded conversations previously owned by the current user", () => {
    const store = makeStore()
    store.setState({
      conversations: [
        makeConversation("source"),
        makeConversation("someone-elses", "another"),
        makeConversation("unassigned", null),
      ],
    })

    store.getState().applyConversationAssignment({
      ...takeover,
      conversationIds: ["source", "someone-elses", "unassigned", "missing"],
    })

    expect(
      store
        .getState()
        .conversations.map((conversation) => conversation.assignedUserId),
    ).toEqual(["other", "other", "other"])
    expect(store.getState().assignmentNotices).toEqual({ source: "other" })
  })

  test.each([
    { assignedUserId: "third", assignedInboxTeamId: null },
    { assignedUserId: null, assignedInboxTeamId: null },
    { assignedUserId: null, assignedInboxTeamId: "team" },
    { assignedUserId: "me", assignedInboxTeamId: null },
  ])("clears a stale notice after assignment changes to $assignedUserId/$assignedInboxTeamId", (assignment) => {
    const store = makeStore()
    store.getState().applyConversationAssignment(takeover)

    store.getState().applyConversationAssignment({
      ...takeover,
      ...assignment,
      assignedBy: assignment.assignedUserId,
    })

    expect(store.getState().assignmentNotices).toEqual({})
    expect(store.getState().conversations[0]).toMatchObject(assignment)
  })

  test("keeps notices while switching conversations", () => {
    const store = makeStore()
    store.getState().applyConversationAssignment(takeover)

    store.getState().setActiveConversationId("unrelated")
    store.getState().setActiveConversationId("source")

    expect(store.getState().assignmentNotices).toEqual({ source: "other" })
  })
})

describe("chat store local assignment", () => {
  test.each([
    { value: "u_me", assignedUserId: "me", assignedInboxTeamId: null },
    { value: "t_team", assignedUserId: null, assignedInboxTeamId: "team" },
    { value: null, assignedUserId: null, assignedInboxTeamId: null },
  ])("updates the active conversation and clears its notice for $value", ({
    value,
    ...assignment
  }) => {
    const store = makeStore()
    store.setState({
      assignmentNotices: { source: "other", unrelated: "third" },
    })
    const listener = vi.fn()
    store.subscribe(listener)

    store.getState().setAssignee(value)

    expect(listener).toHaveBeenCalledTimes(1)
    expect(store.getState().conversations[0]).toMatchObject(assignment)
    expect(store.getState().assignmentNotices).toEqual({ unrelated: "third" })
  })

  test("targets the captured source conversation after the active conversation changes", () => {
    const store = makeStore()
    const sourceId = store.getState().activeConversationId ?? ""
    store.setState({
      assignmentNotices: { source: "other", unrelated: "third" },
    })
    store.getState().setActiveConversationId("unrelated")
    const unrelated = store.getState().conversations[1]

    store.getState().setAssignee("u_new-owner", sourceId)

    expect(store.getState().conversations[0].assignedUserId).toBe("new-owner")
    expect(store.getState().conversations[1]).toBe(unrelated)
    expect(store.getState().assignmentNotices).toEqual({ unrelated: "third" })
    expect(store.getState().activeConversationId).toBe("unrelated")
  })

  test("does not fall back to the active conversation if the source was removed", () => {
    const store = makeStore()

    store.getState().setAssignee("u_new-owner", "missing")

    expect(store.getState().conversations[0].assignedUserId).toBe("me")
  })

  test("clears only the deleted conversation's notice", () => {
    const store = makeStore()
    store.setState({
      assignmentNotices: { source: "other", unrelated: "third" },
    })

    store.getState().deleteConversation("source")

    expect(store.getState().assignmentNotices).toEqual({ unrelated: "third" })
    expect(store.getState().activeConversationId).toBe("unrelated")
  })

  test("clears all notices on reset", () => {
    const store = makeStore()
    store.setState({
      assignmentNotices: { source: "other", unrelated: "third" },
    })

    store.getState().resetState()

    expect(store.getState().assignmentNotices).toEqual({})
    expect(store.getState().conversations).toEqual([])
  })
})

describe("chat store assignment refresh", () => {
  test("refreshes ids and assignee objects for the requested conversation, not the active one", async () => {
    const store = makeStore()
    const original = store.getState().conversations
    const assignedUser = { id: "new-owner", name: "New owner" }
    store.setState({
      activeConversationId: "unrelated",
      assignmentNotices: { source: "other", unrelated: "third" },
    })
    findConversation.mockResolvedValue({
      data: {
        ...makeConversation("source", "new-owner"),
        assignedUser,
        contactId: "do-not-overwrite",
      },
    })
    const listener = vi.fn()
    store.subscribe(listener)

    await store.getState().refreshConversationAssignment("workspace", "source")

    expect(findConversation).toHaveBeenCalledWith({
      workspaceId: "workspace",
      id: "source",
    })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(store.getState().conversations[0]).toMatchObject({
      assignedUserId: "new-owner",
      assignedInboxTeamId: null,
      assignedUser,
      assignedInboxTeam: null,
      contactId: "contact-source",
    })
    expect(store.getState().conversations[1]).toBe(original[1])
    expect(store.getState().assignmentNotices).toEqual({ unrelated: "third" })
    expect(store.getState().refreshConversationSummary).toHaveBeenCalledWith(
      "workspace",
    )
  })

  test("preserves a notice if the refreshed assignee still matches it", async () => {
    const store = makeStore()
    store.getState().applyConversationAssignment(takeover)
    findConversation.mockResolvedValue({
      data: makeConversation("source", "other"),
    })

    await store.getState().refreshConversationAssignment("workspace", "source")

    expect(store.getState().assignmentNotices).toEqual({ source: "other" })
  })

  test("refreshes a team assignment and clears the previous takeover notice", async () => {
    const store = makeStore()
    store.getState().applyConversationAssignment(takeover)
    const assignedInboxTeam = { id: "team", name: "Support" }
    findConversation.mockResolvedValue({
      data: {
        ...makeConversation("source", null),
        assignedInboxTeamId: "team",
        assignedInboxTeam,
      },
    })

    await store.getState().refreshConversationAssignment("workspace", "source")

    expect(store.getState().conversations[0]).toMatchObject({
      assignedUserId: null,
      assignedUser: null,
      assignedInboxTeamId: "team",
      assignedInboxTeam,
    })
    expect(store.getState().assignmentNotices).toEqual({})
  })

  test("does not recreate a conversation removed while fetching", async () => {
    const store = makeStore()
    findConversation.mockImplementation(() => {
      store.getState().deleteConversation("source")
      return Promise.resolve({ data: makeConversation("source", "other") })
    })

    await store.getState().refreshConversationAssignment("workspace", "source")

    expect(
      store.getState().conversations.map((conversation) => conversation.id),
    ).toEqual(["unrelated"])
    expect(store.getState().assignmentNotices).toEqual({})
  })

  test("does not change assignment or notices if the refresh fails", async () => {
    const store = makeStore()
    store.setState({ assignmentNotices: { source: "other" } })
    const before = store.getState()
    findConversation.mockRejectedValue(new Error("Unavailable"))

    await expect(
      store.getState().refreshConversationAssignment("workspace", "source"),
    ).rejects.toThrow("Unavailable")

    expect(store.getState().conversations).toBe(before.conversations)
    expect(store.getState().assignmentNotices).toBe(before.assignmentNotices)
    expect(store.getState().refreshConversationSummary).not.toHaveBeenCalled()
  })
})
