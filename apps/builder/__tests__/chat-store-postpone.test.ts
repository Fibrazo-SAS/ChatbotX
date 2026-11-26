import { beforeEach, describe, expect, test, vi } from "vitest"

const { mockFindConversation } = vi.hoisted(() => ({
  mockFindConversation: vi.fn(),
}))

vi.mock("@/lib/orpc/orpc", () => ({
  client: {
    conversationsAPI: {
      findConversationAuthenticatedAPI: mockFindConversation,
      getConversationFilterSummaryAuthenticatedAPI: vi.fn(),
    },
  },
}))
vi.mock("ky", () => ({
  default: { get: vi.fn(), post: vi.fn() },
}))

const { createChatStore } = await import(
  "../src/features/chat/store/chat-store"
)

const conversation = (id: string, postponedUntil: Date | null = null) =>
  ({
    id,
    workspaceId: "ws-1",
    contactId: `contact-${id}`,
    messages: [],
    lastActivityAt: new Date("2026-01-01T00:00:00Z"),
    postponedUntil,
  }) as never

const message = (conversationId: string) => ({
  id: `msg-${conversationId}`,
  workspaceId: "ws-1",
  conversationId,
  createdAt: new Date("2026-01-02T00:00:00Z"),
  messageType: "incoming",
})

beforeEach(() => {
  vi.clearAllMocks()
})

describe("postponed conversations in the chat store", () => {
  test("removes postponed rows but keeps the active detail for the notice", () => {
    const store = createChatStore()
    const first = conversation("conv-1")
    const second = conversation("conv-2")
    store.setState({
      conversations: [first, second],
      activeConversationId: "conv-1",
      activeConversationDetail: first,
    })

    store.getState().removePostponedConversations(["conv-1"])

    expect(store.getState().conversations.map((item) => item.id)).toEqual([
      "conv-2",
    ])
    expect(store.getState().activeConversationId).toBe("conv-1")
    expect(store.getState().activeConversationDetail).toBe(first)
  })

  test("stores and clears the local postpone notice", () => {
    const store = createChatStore()
    store.getState().setPostponeNotice("conv-1", 4)
    expect(store.getState().postponeNotices).toEqual({ "conv-1": 4 })
    store.getState().clearPostponeNotice("conv-1")
    expect(store.getState().postponeNotices).toEqual({})
  })

  test("clears the notice and the active detail when the postpone ends", () => {
    const store = createChatStore()
    const active = conversation("conv-1", new Date(Date.now() + 60_000))
    store.setState({
      activeConversationId: "conv-1",
      activeConversationDetail: active,
      postponeNotices: { "conv-1": 1 },
    })
    store.getState().applyConversationPostpone({
      workspaceId: "ws-1",
      conversationIds: ["conv-1"],
      postponedUntil: null,
    })
    expect(store.getState().postponeNotices).toEqual({})
    expect(store.getState().activeConversationDetail?.postponedUntil).toBeNull()
  })

  test("does not prepend a fetched conversation that is still postponed", async () => {
    const store = createChatStore()
    mockFindConversation.mockResolvedValue({
      data: conversation("conv-new", new Date(Date.now() + 60_000)),
    })

    await store
      .getState()
      .updateConversationViaMessage(message("conv-new") as never)

    expect(store.getState().conversations).toEqual([])
  })

  test("still prepends a fetched conversation that is due or not postponed", async () => {
    const store = createChatStore()
    mockFindConversation.mockResolvedValue({
      data: conversation("conv-new", new Date(Date.now() - 60_000)),
    })

    await store
      .getState()
      .updateConversationViaMessage(message("conv-new") as never)

    expect(store.getState().conversations.map((item) => item.id)).toEqual([
      "conv-new",
    ])
  })

  test("keeps a loaded postponed row in the postponed view", async () => {
    const store = createChatStore()
    const postponed = conversation("conv-1", new Date(Date.now() + 60_000))
    store.setState({
      conversations: [postponed] as never,
      filters: { postponedOnly: true },
    })

    await store
      .getState()
      .updateConversationViaMessage(message("conv-1") as never)

    expect(store.getState().conversations.map((item) => item.id)).toEqual([
      "conv-1",
    ])
  })

  test("removes a future postpone in the normal view", () => {
    const store = createChatStore()
    store.setState({ conversations: [conversation("conv-1")] as never })

    store.getState().applyConversationPostpone({
      workspaceId: "ws-1",
      conversationIds: ["conv-1"],
      postponedUntil: new Date(Date.now() + 60_000).toISOString(),
    })

    expect(store.getState().conversations).toEqual([])
  })

  test("keeps a future postpone in the postponed view", () => {
    const store = createChatStore()
    store.setState({
      conversations: [conversation("conv-1")] as never,
      filters: { postponedOnly: true },
    })

    store.getState().applyConversationPostpone({
      workspaceId: "ws-1",
      conversationIds: ["conv-1"],
      postponedUntil: new Date(Date.now() + 60_000).toISOString(),
    })

    expect(store.getState().conversations.map((item) => item.id)).toEqual([
      "conv-1",
    ])
  })

  test("drops a loaded row when a message arrives while it is still postponed", async () => {
    const store = createChatStore()
    store.setState({
      conversations: [
        conversation("conv-1", new Date(Date.now() + 60_000)),
      ] as never,
    })

    await store
      .getState()
      .updateConversationViaMessage(message("conv-1") as never)

    expect(store.getState().conversations).toEqual([])
  })
})
