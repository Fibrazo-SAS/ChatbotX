import ky from "ky"
import { beforeEach, describe, expect, test, vi } from "vitest"
import {
  type ChatStore,
  createChatStore,
} from "../src/features/chat/store/chat-store"
import { selectActiveConversation } from "../src/features/chat/store/chat-store-selectors"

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
  test("retains transferred detail after exact membership removes its personal-inbox row", async () => {
    const store = makeStore()
    store.setState({ filters: { mineOnly: true } })
    store.getState().applyConversationAssignment({
      ...takeover,
      assignedBy: "me",
      assignmentKind: "transfer",
    })
    vi.mocked(ky.post).mockReturnValue({
      json: async () => ({ data: [], nextCursor: null }),
    } as ReturnType<typeof ky.post>)
    await store
      .getState()
      .reconcileConversationMembership("workspace", ["source"])
    expect(
      store.getState().conversations.map((conversation) => conversation.id),
    ).toEqual(["unrelated"])
    expect(store.getState().activeConversationId).toBe("source")
    expect(selectActiveConversation(store.getState())).toMatchObject({
      id: "source",
      assignedUserId: "other",
    })
    expect(store.getState().transferNotices).toEqual({ source: "other" })
    store.getState().setAssignee("u_me", "source")
    expect(selectActiveConversation(store.getState())?.assignedUserId).toBe(
      "me",
    )
    expect(store.getState().transferNotices).toEqual({})
  })

  test("inserts an off-page recipient row without selecting it or resetting the cursor", async () => {
    const store = makeStore()
    store.setState({
      nextCursorConversation: "cursor",
      filters: { mineOnly: true },
    })
    vi.mocked(ky.post).mockReturnValue({
      json: async () => ({
        data: [makeConversation("received")],
        nextCursor: null,
      }),
    } as ReturnType<typeof ky.post>)
    await store
      .getState()
      .reconcileConversationMembership("workspace", ["received"])
    expect(store.getState().conversations[0].id).toBe("received")
    expect(store.getState().nextCursorConversation).toBe("cursor")
    expect(store.getState().activeConversationId).toBe("source")
  })

  test("does not reinsert a transferred row when a later message arrives in Mías", async () => {
    const store = makeStore()
    store.setState({
      conversations: [],
      activeConversationDetail: makeConversation("source", "other"),
      filters: { mineOnly: true },
    })
    vi.mocked(ky.post).mockReturnValue({
      json: async () => ({ data: [] }),
    } as ReturnType<typeof ky.post>)
    await store.getState().updateConversationViaMessage({
      id: "message",
      conversationId: "source",
      workspaceId: "workspace",
      createdAt: new Date(),
    } as Parameters<ChatStore["updateConversationViaMessage"]>[0])
    expect(store.getState().conversations).toEqual([])
    expect(selectActiveConversation(store.getState())?.messages[0].id).toBe(
      "message",
    )
    expect(findConversation).not.toHaveBeenCalled()
  })

  test("does not lose a membership response when an unrelated chat is assigned", async () => {
    const store = makeStore()
    store.setState({ filters: { mineOnly: true } })
    store.getState().applyConversationAssignment({
      ...takeover,
      assignedBy: "me",
      assignmentKind: "transfer",
    })
    let finish: (value: unknown) => void = () => undefined
    vi.mocked(ky.post).mockReturnValue({
      json: () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    } as ReturnType<typeof ky.post>)
    const pending = store
      .getState()
      .reconcileConversationMembership("workspace", ["source"])
    store.getState().applyConversationAssignment({
      ...takeover,
      conversationIds: ["unrelated"],
    })
    finish({ data: [] })
    await pending
    expect(
      store.getState().conversations.map((conversation) => conversation.id),
    ).toEqual(["unrelated"])
    expect(selectActiveConversation(store.getState())?.assignedUserId).toBe(
      "other",
    )
  })

  test("refetches a changed target instead of overwriting a newer message with a pending membership response", async () => {
    const store = makeStore()
    let finish: (value: unknown) => void = () => undefined
    const latest = {
      ...makeConversation("source"),
      messages: [{ id: "new-message" }],
      lastActivityAt: new Date("2026-11-25T12:00:00Z"),
    }
    vi.mocked(ky.post)
      .mockReturnValue({
        json: async () => ({ data: [latest] }),
      } as ReturnType<typeof ky.post>)
      .mockReturnValueOnce({
        json: () =>
          new Promise((resolve) => {
            finish = resolve
          }),
      } as ReturnType<typeof ky.post>)
    const pending = store
      .getState()
      .reconcileConversationMembership("workspace", ["source"])
    store.getState().updateConversation("source", {
      messages:
        latest.messages as ChatStore["conversations"][number]["messages"],
      lastActivityAt: latest.lastActivityAt,
    })
    finish({ data: [makeConversation("source")] })
    await pending
    expect(selectActiveConversation(store.getState())?.messages[0].id).toBe(
      "new-message",
    )
    expect(ky.post).toHaveBeenCalledTimes(2)
  })

  test("coalesces overlapping reconciliation calls and processes newly queued targets", async () => {
    const store = makeStore()
    let finish: (value: unknown) => void = () => undefined
    vi.mocked(ky.post)
      .mockReturnValue({
        json: async () => ({ data: [makeConversation("unrelated")] }),
      } as ReturnType<typeof ky.post>)
      .mockReturnValueOnce({
        json: () =>
          new Promise((resolve) => {
            finish = resolve
          }),
      } as ReturnType<typeof ky.post>)
    const first = store
      .getState()
      .reconcileConversationMembership("workspace", ["source"])
    const second = store
      .getState()
      .reconcileConversationMembership("workspace", ["unrelated"])
    expect(ky.post).toHaveBeenCalledOnce()
    finish({ data: [makeConversation("source")] })
    await Promise.all([first, second])
    expect(ky.post).toHaveBeenCalledTimes(2)
    expect(store.getState().conversations).toHaveLength(2)
  })

  test("bounds immediate retries for a continuously changing target", async () => {
    vi.useFakeTimers()
    const store = makeStore()
    try {
      vi.mocked(ky.post).mockImplementation(
        () =>
          ({
            json: () => {
              store
                .getState()
                .updateConversation("source", { adminRepliedAt: new Date() })
              return Promise.resolve({ data: [makeConversation("source")] })
            },
          }) as ReturnType<typeof ky.post>,
      )
      await store
        .getState()
        .reconcileConversationMembership("workspace", ["source"])
      expect(ky.post).toHaveBeenCalledTimes(2)
      expect(vi.getTimerCount()).toBe(1)
      store.getState().resetState()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  test("ignores a membership response from previous filters", async () => {
    const store = makeStore()
    let finish: (result: unknown) => void = () => undefined
    vi.mocked(ky.post).mockReturnValue({
      json: () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    } as ReturnType<typeof ky.post>)
    const pending = store
      .getState()
      .reconcileConversationMembership("workspace", ["source"])
    store.getState().setFilters({ mineOnly: true })
    finish({ data: [], nextCursor: null })
    await pending
    expect(store.getState().conversations).toHaveLength(2)
  })

  test("does not let an older assignment refresh unlock a newly transferred chat", async () => {
    const store = makeStore()
    let finish: (value: unknown) => void = () => undefined
    findConversation
      .mockResolvedValue({ data: makeConversation("source", "other") })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve
          }),
      )
    const refresh = store
      .getState()
      .refreshConversationAssignment("workspace", "source")
    store.getState().applyConversationAssignment({
      ...takeover,
      assignedBy: "me",
      assignmentKind: "transfer",
    })
    finish({ data: makeConversation("source", "me") })
    await refresh
    expect(selectActiveConversation(store.getState())?.assignedUserId).toBe(
      "other",
    )
    expect(store.getState().transferNotices).toEqual({ source: "other" })
  })

  test("clears retained detail on confirmed authorization failure but not a transport error", async () => {
    const store = makeStore()
    store.setState({ activeConversationDetail: makeConversation("source") })
    findConversation.mockRejectedValueOnce(new Error("offline"))
    await expect(
      store.getState().refreshConversationAssignment("workspace", "source"),
    ).rejects.toThrow("offline")
    expect(selectActiveConversation(store.getState())?.id).toBe("source")
    findConversation.mockRejectedValueOnce({ code: "FORBIDDEN" })
    await expect(
      store.getState().refreshConversationAssignment("workspace", "source"),
    ).rejects.toEqual({ code: "FORBIDDEN" })
    expect(selectActiveConversation(store.getState())?.id).not.toBe("source")
  })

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
