import type { RealtimeMessageDelivery } from "@chatbotx.io/partysocket-config"
import { beforeEach, describe, expect, test, vi } from "vitest"

const {
  mockFindConversationAuthenticatedAPI,
  mockGetConversationFilterSummaryAuthenticatedAPI,
  mockKyGet,
  mockKyPost,
} = vi.hoisted(() => ({
  mockFindConversationAuthenticatedAPI: vi.fn(),
  mockGetConversationFilterSummaryAuthenticatedAPI: vi.fn(),
  mockKyGet: vi.fn(),
  mockKyPost: vi.fn(),
}))

vi.mock("@/lib/orpc/orpc", () => ({
  client: {
    conversationsAPI: {
      findConversationAuthenticatedAPI: mockFindConversationAuthenticatedAPI,
      getConversationFilterSummaryAuthenticatedAPI:
        mockGetConversationFilterSummaryAuthenticatedAPI,
    },
  },
}))

vi.mock("ky", () => ({
  default: {
    get: mockKyGet,
    post: mockKyPost,
  },
}))

const { createChatStore } = await import(
  "../src/features/chat/store/chat-store"
)

type TestConversation = {
  id: string
  workspaceId: string
  contactId: string
  messages: unknown[]
  lastActivityAt: Date | null
  agentLastReadAt?: Date
}

type TestMessage = {
  id: string
  workspaceId: string
  conversationId: string
  createdAt: Date
  messageType: string
}

const makeConversation = (id: string, lastActivityAt: Date) =>
  ({
    id,
    workspaceId: "ws-1",
    contactId: `contact-${id}`,
    messages: [],
    lastActivityAt,
  }) as TestConversation

const makeMessage = (conversationId: string, createdAt: Date) =>
  ({
    id: `msg-${conversationId}`,
    workspaceId: "ws-1",
    conversationId,
    createdAt,
    messageType: "incoming",
  }) as TestMessage

const makeDelivery = (
  attemptId: string,
  revision: number,
  status: RealtimeMessageDelivery["status"] = "sending",
): RealtimeMessageDelivery =>
  ({
    version: 1,
    channel: "whatsapp",
    attemptId,
    revision,
    status,
    parts: [],
    updatedAt: "2026-01-01T00:00:00.000Z",
  }) as RealtimeMessageDelivery

const makeDeliveryEvent = (
  overrides: Partial<{
    messageId: string
    conversationId: string
    inboxId: string
    attemptId: string
    revision: number
    delivery: ReturnType<typeof makeDelivery>
  }> = {},
) => {
  const delivery = overrides.delivery ?? makeDelivery("attempt-1", 2)
  return {
    messageId: "msg-conv-1",
    conversationId: "conv-1",
    inboxId: "inbox-1",
    attemptId: delivery.attemptId,
    revision: delivery.revision,
    delivery,
    ...overrides,
  }
}

const setConversationUrl = (conversationId: string | null) => {
  window.history.replaceState(
    {},
    "",
    conversationId ? `/?conversationId=${conversationId}` : "/",
  )
}

type TestSummary = {
  assigneeInboxTeams: { id: string; count: number }[]
  assigneeUsers: { id: string; count: number }[]
  channels: { channel: string; count: number }[]
  direct: { mine: number; unassigned: number; unread: number }
  filteredTotal: number
  total: number
}

const makeSummary = (overrides: Partial<TestSummary> = {}): TestSummary => ({
  assigneeInboxTeams: [],
  assigneeUsers: [],
  channels: [],
  direct: { mine: 0, unassigned: 0, unread: 0 },
  filteredTotal: 0,
  total: 0,
  ...overrides,
})

const mockConversationPage = (
  conversations: TestConversation[],
  nextCursor: string | null = null,
  summary: TestSummary = makeSummary(),
) => {
  mockKyPost.mockReturnValue({
    json: vi.fn().mockResolvedValue({
      data: conversations,
      nextCursor,
      summary,
    }),
  })
}

describe("chat store conversation updates", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setConversationUrl(null)
  })

  test("updates assignment IDs for local and realtime changes", () => {
    const store = createChatStore()
    const conversation = {
      ...makeConversation("1", new Date()),
      assignedUserId: null,
      assignedInboxTeamId: null,
      assignedUser: null,
      assignedInboxTeam: null,
    }
    store.setState({
      conversations: [conversation] as never,
      activeConversationId: "1",
    })

    store.getState().setAssignee("u_4")
    expect(store.getState().conversations[0]?.assignedUserId).toBe("4")

    store.getState().updateConversations(["1"], {
      assignedUserId: "6",
      assignedInboxTeamId: null,
    })
    expect(store.getState().conversations[0]?.assignedUserId).toBe("6")

    store.getState().setAssignee("t_5")
    expect(store.getState().conversations[0]?.assignedInboxTeamId).toBe("5")
    expect(store.getState().conversations[0]?.assignedUserId).toBeNull()

    store.getState().setAssignee(null)
    expect(store.getState().conversations[0]?.assignedUserId).toBeNull()
    expect(store.getState().conversations[0]?.assignedInboxTeamId).toBeNull()
  })

  test("applies the newest matching delivery event and rejects stale revisions", () => {
    const store = createChatStore()
    const conversation = {
      ...makeConversation("conv-1", new Date()),
      contactInboxes: [{ inboxId: "inbox-1" }],
    }
    const message = {
      ...makeMessage("conv-1", new Date()),
      id: "msg-conv-1",
      contentAttributes: { delivery: makeDelivery("attempt-1", 1) },
    }
    store.setState({
      conversations: [conversation] as never,
      activeConversationId: "conv-1",
      messages: [message] as never,
    })

    store.getState().updateMessageDelivery(makeDeliveryEvent())
    store
      .getState()
      .updateMessageDelivery(
        makeDeliveryEvent({ delivery: makeDelivery("attempt-1", 1, "failed") }),
      )
    store.getState().updateMessageDelivery(
      makeDeliveryEvent({
        delivery: makeDelivery("attempt-old", 1, "failed"),
      }),
    )

    expect(
      (store.getState().messages[0]?.contentAttributes as { delivery: unknown })
        .delivery,
    ).toEqual(makeDelivery("attempt-1", 2))
  })

  test("buffers a delivery event that arrives before its messageCreated snapshot", async () => {
    const store = createChatStore()
    const conversation = {
      ...makeConversation("conv-1", new Date()),
      contactInboxes: [{ inboxId: "inbox-1" }],
    }
    store.setState({
      conversations: [conversation] as never,
      activeConversationId: "conv-1",
    })
    store.getState().updateMessageDelivery(makeDeliveryEvent())

    await store.getState().handleNewMessage({
      ...makeMessage("conv-1", new Date()),
      id: "msg-conv-1",
      contentAttributes: { delivery: makeDelivery("attempt-1", 1) },
    } as never)

    expect(
      (store.getState().messages[0]?.contentAttributes as { delivery: unknown })
        .delivery,
    ).toEqual(makeDelivery("attempt-1", 2))
  })

  test("does not apply a delivery event for another inbox or conversation", () => {
    const store = createChatStore()
    const conversation = {
      ...makeConversation("conv-1", new Date()),
      contactInboxes: [{ inboxId: "inbox-1" }],
    }
    const message = {
      ...makeMessage("conv-1", new Date()),
      id: "msg-conv-1",
      contentAttributes: { delivery: makeDelivery("attempt-1", 1) },
    }
    store.setState({
      conversations: [conversation] as never,
      activeConversationId: "conv-1",
      messages: [message] as never,
    })

    store
      .getState()
      .updateMessageDelivery(makeDeliveryEvent({ inboxId: "inbox-other" }))
    store
      .getState()
      .updateMessageDelivery(
        makeDeliveryEvent({ conversationId: "conv-other" }),
      )

    expect(
      (store.getState().messages[0]?.contentAttributes as { delivery: unknown })
        .delivery,
    ).toEqual(makeDelivery("attempt-1", 1))
  })

  test("reconciles persisted delivery state without replacing a newer event", async () => {
    const store = createChatStore()
    const conversation = {
      ...makeConversation("conv-1", new Date()),
      contactInboxes: [{ inboxId: "inbox-1" }],
    }
    const message = {
      ...makeMessage("conv-1", new Date()),
      id: "msg-conv-1",
      contentAttributes: {
        delivery: makeDelivery("attempt-1", 2, "delivered"),
      },
    }
    store.setState({
      conversations: [conversation] as never,
      activeConversationId: "conv-1",
      messages: [message] as never,
    })
    mockKyGet.mockReturnValue({
      json: vi.fn().mockResolvedValue({
        data: [
          {
            ...message,
            contentAttributes: {
              delivery: makeDelivery("attempt-1", 1, "sending"),
            },
          },
        ],
        nextCursor: null,
      }),
    })

    await store.getState().reconcileMessages("ws-1")

    expect(mockKyGet).toHaveBeenCalledWith(
      "/api/workspaces/ws-1/messages",
      expect.objectContaining({
        searchParams: {
          perPage: 20,
          cursor: "",
          conversationId: "conv-1",
        },
      }),
    )
    expect(
      (store.getState().messages[0]?.contentAttributes as { delivery: unknown })
        .delivery,
    ).toEqual(makeDelivery("attempt-1", 2, "delivered"))
  })

  test("reconcileConversations replaces the head of the list and keeps older rows", async () => {
    const store = createChatStore()
    const oldHead = makeConversation(
      "conv-old",
      new Date("2026-01-01T00:00:00Z"),
    )
    const older = makeConversation(
      "conv-older",
      new Date("2025-12-31T00:00:00Z"),
    )
    const freshHead = makeConversation(
      "conv-fresh",
      new Date("2026-01-02T00:00:00Z"),
    )
    store.setState({
      conversations: [oldHead, older] as never,
      nextCursorConversation: "cursor-1",
    })
    mockKyPost.mockReturnValue({
      json: vi.fn().mockResolvedValue({
        data: [freshHead],
        nextCursor: "cursor-fresh",
        summary: makeSummary(),
      }),
    })

    await store.getState().reconcileConversations("ws-1")

    expect(store.getState().conversations.map((c) => c.id)).toEqual([
      "conv-fresh",
      "conv-old",
      "conv-older",
    ])
    expect(store.getState().nextCursorConversation).toBe("cursor-1")
  })

  test("refreshSysbrazoTicketStatuses drops rows that no longer match the ticket filter", async () => {
    const store = createChatStore()
    const stillOpen = {
      ...makeConversation("conv-open", new Date("2026-01-01T00:00:00Z")),
      sysbrazoTicketStatus: {
        hasMassiveIncident: false,
        hasOpenTicket: true,
        openTicketCount: 1,
        openTicketDisplayIds: ["T-1"],
        ticketStatusCheckedAt: null,
        ticketStatusVerified: true,
      },
    }
    const closed = {
      ...makeConversation("conv-closed", new Date("2026-01-01T01:00:00Z")),
      sysbrazoTicketStatus: {
        hasMassiveIncident: false,
        hasOpenTicket: false,
        openTicketCount: 0,
        openTicketDisplayIds: [],
        ticketStatusCheckedAt: null,
        ticketStatusVerified: true,
      },
    }
    store.setState({
      conversations: [stillOpen, closed] as never,
      activeConversationId: "conv-closed",
      filters: { hasOpenSysbrazoTicket: true } as never,
    })
    mockFindConversationAuthenticatedAPI.mockImplementation(
      async ({ id }: { id: string }) => ({
        data: id === "conv-open" ? stillOpen : closed,
      }),
    )
    mockGetConversationFilterSummaryAuthenticatedAPI.mockResolvedValue(
      makeSummary(),
    )

    await store
      .getState()
      .refreshSysbrazoTicketStatuses("ws-1", ["conv-open", "conv-closed"])

    expect(store.getState().conversations.map((c) => c.id)).toEqual([
      "conv-open",
    ])
    expect(store.getState().activeConversationId).toBeNull()
  })

  test("refreshSysbrazoTicketStatuses patches only loaded conversations and refreshes counters", async () => {
    vi.useFakeTimers()
    const store = createChatStore()
    const loaded = makeConversation(
      "conv-loaded",
      new Date("2026-01-01T00:00:00Z"),
    )
    store.setState({
      conversations: [
        loaded,
        makeConversation("conv-other", new Date("2026-01-01T01:00:00Z")),
      ] as never,
    })
    const status = {
      hasMassiveIncident: true,
      hasOpenTicket: true,
      openTicketCount: 1,
      openTicketDisplayIds: ["T-1"],
      ticketStatusCheckedAt: null,
      ticketStatusVerified: true,
    }
    mockFindConversationAuthenticatedAPI.mockResolvedValue({
      data: { ...loaded, sysbrazoTicketStatus: status },
    })
    mockGetConversationFilterSummaryAuthenticatedAPI.mockResolvedValue(
      makeSummary({ filteredTotal: 3 }),
    )

    await store
      .getState()
      .refreshSysbrazoTicketStatuses("ws-1", ["conv-loaded", "conv-unloaded"])

    expect(mockFindConversationAuthenticatedAPI).toHaveBeenCalledOnce()
    expect(mockFindConversationAuthenticatedAPI).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      id: "conv-loaded",
    })
    expect(
      store.getState().conversations[0]?.sysbrazoTicketStatus,
    ).toMatchObject(status)

    await vi.runAllTimersAsync()
    expect(store.getState().conversationSummary?.filteredTotal).toBe(3)
    vi.useRealTimers()
  })

  test("initActiveConversationFromUrl moves an already loaded conversation to the top without fetching it", async () => {
    const store = createChatStore()
    const first = makeConversation(
      "conv-first",
      new Date("2026-01-01T00:00:00Z"),
    )
    const loaded = makeConversation(
      "conv-deep-link",
      new Date("2026-01-01T01:00:00Z"),
    )
    store.setState({
      conversations: [first, loaded] as never,
      messages: [
        makeMessage("conv-first", new Date("2026-01-01T02:00:00Z")),
      ] as never,
    })
    setConversationUrl("conv-deep-link")

    await store.getState().initActiveConversationFromUrl("ws-1")

    expect(mockFindConversationAuthenticatedAPI).not.toHaveBeenCalled()
    expect(store.getState().activeConversationId).toBe("conv-deep-link")
    expect(store.getState().isBootstrappingUrlConversation).toBe(false)
    expect(store.getState().conversations).toEqual([loaded, first])
    expect(store.getState().messages).toEqual([])
  })

  test("initActiveConversationFromUrl fetches, prepends, and selects a missing conversation", async () => {
    const store = createChatStore()
    const existing = makeConversation(
      "conv-existing",
      new Date("2026-01-01T00:00:00Z"),
    )
    const deepLinked = makeConversation(
      "conv-deep-link",
      new Date("2026-01-02T00:00:00Z"),
    )
    store.setState({ conversations: [existing] as never })
    setConversationUrl("conv-deep-link")
    mockFindConversationAuthenticatedAPI.mockResolvedValue({ data: deepLinked })

    await store.getState().initActiveConversationFromUrl("ws-1")

    expect(mockFindConversationAuthenticatedAPI).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      id: "conv-deep-link",
    })
    expect(store.getState().conversations).toEqual([deepLinked, existing])
    expect(store.getState().activeConversationId).toBe("conv-deep-link")
    expect(store.getState().isBootstrappingUrlConversation).toBe(false)
  })

  test("initActiveConversationFromUrl does not open a still-postponed conversation", async () => {
    const store = createChatStore()
    const postponed = {
      ...makeConversation("conv-deep-link", new Date("2026-01-02T00:00:00Z")),
      postponedUntil: new Date(Date.now() + 60_000),
    }
    setConversationUrl("conv-deep-link")
    mockFindConversationAuthenticatedAPI.mockResolvedValue({ data: postponed })

    await store.getState().initActiveConversationFromUrl("ws-1")

    expect(store.getState().conversations).toEqual([])
    expect(store.getState().activeConversationId).toBeNull()
    expect(store.getState().isBootstrappingUrlConversation).toBe(false)
  })

  test("initActiveConversationFromUrl leaves selection empty when the URL conversation cannot be loaded", async () => {
    const store = createChatStore()
    setConversationUrl("conv-missing")
    mockFindConversationAuthenticatedAPI.mockRejectedValue(new Error("missing"))

    await store.getState().initActiveConversationFromUrl("ws-1")

    expect(mockFindConversationAuthenticatedAPI).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      id: "conv-missing",
    })
    expect(store.getState().activeConversationId).toBeNull()
    expect(store.getState().isBootstrappingUrlConversation).toBe(false)
  })

  test("initActiveConversationFromUrl is a no-op without a conversation id in the URL", async () => {
    const store = createChatStore()

    await store.getState().initActiveConversationFromUrl("ws-1")

    expect(mockFindConversationAuthenticatedAPI).not.toHaveBeenCalled()
    expect(store.getState().activeConversationId).toBeNull()
    expect(store.getState().isBootstrappingUrlConversation).toBe(false)
  })

  test("loadMoreConversations appends only conversations not already present", async () => {
    const store = createChatStore()
    const existing = makeConversation(
      "conv-1",
      new Date("2026-01-01T00:00:00Z"),
    )
    const duplicate = {
      ...existing,
      messages: [{ id: "fresh-message" }],
    }
    const next = makeConversation("conv-2", new Date("2026-01-01T01:00:00Z"))
    store.setState({
      conversations: [existing] as never,
      nextCursorConversation: "cursor-1",
    })
    mockConversationPage([duplicate, next] as TestConversation[])

    await store.getState().loadMoreConversations("ws-1")

    expect(store.getState().conversations.map((c) => c.id)).toEqual([
      "conv-1",
      "conv-2",
    ])
    expect(store.getState().conversations[0]).toBe(existing)
  })

  test("loadMoreConversations does not auto-select the first item when a URL conversation id exists", async () => {
    const store = createChatStore()
    const first = makeConversation("conv-1", new Date("2026-01-01T00:00:00Z"))
    setConversationUrl("conv-missing")
    mockConversationPage([first])

    await store.getState().loadMoreConversations("ws-1")

    expect(store.getState().activeConversationId).toBeNull()
  })

  test("loadMoreConversations can ignore the URL conversation id for filter reloads", async () => {
    const store = createChatStore()
    const first = makeConversation("conv-1", new Date("2026-01-01T00:00:00Z"))
    setConversationUrl("conv-missing")
    mockConversationPage([first])

    await store
      .getState()
      .loadMoreConversations("ws-1", { respectUrlConversationId: false })

    expect(store.getState().activeConversationId).toBe("conv-1")
  })

  test("loadMoreConversations auto-selects the first item when the URL has no conversation id", async () => {
    const store = createChatStore()
    const first = makeConversation("conv-1", new Date("2026-01-01T00:00:00Z"))
    store.setState({
      messages: [
        makeMessage("conv-old", new Date("2026-01-01T01:00:00Z")),
      ] as never,
    })
    mockConversationPage([first])

    await store.getState().loadMoreConversations("ws-1")

    expect(store.getState().activeConversationId).toBe("conv-1")
    expect(store.getState().messages).toEqual([])
  })

  test("initActiveConversationFromUrl waits for the first page before fetching a URL conversation", async () => {
    const store = createChatStore()
    const first = makeConversation("conv-1", new Date("2026-01-01T00:00:00Z"))
    const deepLinked = makeConversation(
      "conv-deep-link",
      new Date("2026-01-01T01:00:00Z"),
    )
    type PageResponse = {
      data: TestConversation[]
      nextCursor: string | null
    }
    let resolvePage: (value: PageResponse) => void = () => {
      throw new Error("Page resolver was not initialized")
    }
    const pageResponse = new Promise<PageResponse>((resolve) => {
      resolvePage = resolve
    })
    setConversationUrl("conv-deep-link")
    mockKyPost.mockReturnValue({
      json: vi.fn().mockReturnValue(pageResponse),
    })

    const loadPromise = store.getState().loadMoreConversations("ws-1")
    const bootstrapPromise = store
      .getState()
      .initActiveConversationFromUrl("ws-1")
    resolvePage({ data: [first, deepLinked], nextCursor: null })
    await Promise.all([loadPromise, bootstrapPromise])

    expect(mockFindConversationAuthenticatedAPI).not.toHaveBeenCalled()
    expect(store.getState().activeConversationId).toBe("conv-deep-link")
    expect(store.getState().conversations).toEqual([deepLinked, first])
  })

  test("initActiveConversationFromUrl continues when the first page request fails", async () => {
    const store = createChatStore()
    const deepLinked = makeConversation(
      "conv-deep-link",
      new Date("2026-01-01T01:00:00Z"),
    )
    setConversationUrl("conv-deep-link")
    mockKyPost.mockReturnValue({
      json: vi.fn().mockRejectedValue(new Error("list failed")),
    })
    mockFindConversationAuthenticatedAPI.mockResolvedValue({ data: deepLinked })

    const loadPromise = store
      .getState()
      .loadMoreConversations("ws-1")
      .catch(() => undefined)
    const bootstrapPromise = store
      .getState()
      .initActiveConversationFromUrl("ws-1")

    await Promise.all([loadPromise, bootstrapPromise])

    expect(mockFindConversationAuthenticatedAPI).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      id: "conv-deep-link",
    })
    expect(store.getState().activeConversationId).toBe("conv-deep-link")
    expect(store.getState().isLoadingConversation).toBe(false)
    expect(store.getState().isBootstrappingUrlConversation).toBe(false)
  })

  test("loadMoreConversations keeps a conversation prepended while the page request was in flight", async () => {
    const store = createChatStore()
    const deepLinked = makeConversation(
      "conv-deep-link",
      new Date("2026-01-02T00:00:00Z"),
    )
    const firstPageItem = makeConversation(
      "conv-page-1",
      new Date("2026-01-01T00:00:00Z"),
    )
    type PageResponse = {
      data: TestConversation[]
      nextCursor: string | null
    }
    let resolvePage: (value: PageResponse) => void = () => {
      throw new Error("Page resolver was not initialized")
    }
    const pageResponse = new Promise<PageResponse>((resolve) => {
      resolvePage = resolve
    })
    mockKyPost.mockReturnValue({
      json: vi.fn().mockReturnValue(pageResponse),
    })

    const loadPromise = store.getState().loadMoreConversations("ws-1")
    store.getState().prependConversation(deepLinked as never)
    resolvePage({ data: [firstPageItem], nextCursor: null })
    await loadPromise

    expect(store.getState().conversations.map((c) => c.id)).toEqual([
      "conv-deep-link",
      "conv-page-1",
    ])
  })

  test("updateConversationViaMessage moves an existing conversation to the top and refreshes lastActivityAt", async () => {
    const store = createChatStore()
    const oldFirst = makeConversation(
      "conv-1",
      new Date("2026-01-01T00:00:00Z"),
    )
    const target = makeConversation("conv-2", new Date("2026-01-01T01:00:00Z"))
    const originalList = [oldFirst, target]
    store.setState({ conversations: originalList as never })

    const message = makeMessage("conv-2", new Date("2026-01-02T00:00:00Z"))
    await store.getState().updateConversationViaMessage(message as never)

    const conversations = store.getState().conversations
    expect(conversations).not.toBe(originalList)
    expect(conversations.map((c) => c.id)).toEqual(["conv-2", "conv-1"])
    expect(conversations[0].messages).toEqual([message])
    expect(conversations[0].lastActivityAt).toBe(message.createdAt)
    expect(conversations[1]).toBe(oldFirst)
  })

  test("updateConversationViaMessage fetches and prepends a missing conversation", async () => {
    const store = createChatStore()
    const existing = makeConversation(
      "conv-1",
      new Date("2026-01-01T00:00:00Z"),
    )
    const fetched = makeConversation(
      "conv-new",
      new Date("2026-01-01T02:00:00Z"),
    )
    store.setState({ conversations: [existing] as never })
    mockFindConversationAuthenticatedAPI.mockResolvedValue({ data: fetched })

    const message = makeMessage("conv-new", new Date("2026-01-02T00:00:00Z"))
    await store.getState().updateConversationViaMessage(message as never)

    expect(mockFindConversationAuthenticatedAPI).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      id: "conv-new",
    })
    expect(store.getState().conversations).toEqual([
      { ...fetched, messages: [message] },
      existing,
    ])
  })

  test("loadMoreConversations keeps the first-page summary and ignores summaries from later pages", async () => {
    const store = createChatStore()
    const firstSummary = makeSummary({
      filteredTotal: 2,
      total: 9,
      direct: { mine: 1, unassigned: 2, unread: 3 },
    })
    const laterSummary = makeSummary({ filteredTotal: 99, total: 99 })
    mockConversationPage(
      [makeConversation("conv-1", new Date("2026-01-01T00:00:00Z"))],
      "cursor-1",
      firstSummary,
    )

    await store.getState().loadMoreConversations("ws-1")

    expect(store.getState().conversationSummary).toEqual(firstSummary)

    mockConversationPage(
      [makeConversation("conv-2", new Date("2026-01-01T01:00:00Z"))],
      null,
      laterSummary,
    )
    await store.getState().loadMoreConversations("ws-1")

    expect(store.getState().conversationSummary).toEqual(firstSummary)
  })

  test("resetState clears the summary so a filter reload can replace it", async () => {
    const store = createChatStore()
    store.setState({ conversationSummary: makeSummary({ total: 4 }) as never })

    store.getState().resetState()

    expect(store.getState().conversationSummary).toBeNull()

    const reloaded = makeSummary({ filteredTotal: 1, total: 4 })
    mockConversationPage(
      [makeConversation("conv-1", new Date("2026-01-01T00:00:00Z"))],
      null,
      reloaded,
    )
    await store.getState().loadMoreConversations("ws-1", {
      respectUrlConversationId: false,
    })

    expect(store.getState().conversationSummary).toEqual(reloaded)
  })

  test("readConversation removes the row and decrements counts while the unread filter is active", () => {
    const store = createChatStore()
    const unread = makeConversation(
      "conv-unread",
      new Date("2026-01-01T00:00:00Z"),
    )
    const other = makeConversation(
      "conv-other",
      new Date("2026-01-01T01:00:00Z"),
    )
    store.setState({
      conversations: [unread, other] as never,
      conversationSummary: makeSummary({
        filteredTotal: 5,
        total: 8,
        direct: { mine: 0, unassigned: 0, unread: 5 },
      }) as never,
      filters: { unreadOnly: true },
    })

    store.getState().readConversation("conv-unread")

    expect(store.getState().conversations.map((c) => c.id)).toEqual([
      "conv-other",
    ])
    expect(store.getState().conversationSummary).toEqual(
      makeSummary({
        filteredTotal: 4,
        total: 8,
        direct: { mine: 0, unassigned: 0, unread: 4 },
      }),
    )
  })

  test("readConversation keeps the row and the totals when no unread filter is active", () => {
    const store = createChatStore()
    const conversation = makeConversation(
      "conv-1",
      new Date("2026-01-01T00:00:00Z"),
    )
    const summary = makeSummary({ filteredTotal: 3, total: 3 })
    store.setState({
      conversations: [conversation] as never,
      conversationSummary: summary as never,
      filters: {},
    })

    store.getState().readConversation("conv-1")

    expect(store.getState().conversations.map((c) => c.id)).toEqual(["conv-1"])
    expect(store.getState().conversationSummary).toEqual(summary)
  })

  test("readConversation also decrements the unfiltered total for the legacy unread tag", () => {
    const store = createChatStore()
    store.setState({
      conversations: [
        makeConversation("conv-1", new Date("2026-01-01T00:00:00Z")),
      ] as never,
      conversationSummary: makeSummary({
        filteredTotal: 2,
        total: 7,
        direct: { mine: 0, unassigned: 0, unread: 2 },
      }) as never,
      filters: { tags: ["unread"] },
    })

    store.getState().readConversation("conv-1")

    expect(store.getState().conversationSummary).toEqual(
      makeSummary({
        filteredTotal: 1,
        total: 6,
        direct: { mine: 0, unassigned: 0, unread: 1 },
      }),
    )
  })

  test("refreshConversationSummary collapses a realtime burst into one request", async () => {
    vi.useFakeTimers()
    const store = createChatStore()
    store.setState({ filters: { unreadOnly: true } })
    mockGetConversationFilterSummaryAuthenticatedAPI.mockResolvedValue(
      makeSummary({ total: 3 }),
    )

    store.getState().refreshConversationSummary("ws-1")
    store.getState().refreshConversationSummary("ws-1")
    store.getState().refreshConversationSummary("ws-1")
    await vi.advanceTimersByTimeAsync(1600)

    expect(
      mockGetConversationFilterSummaryAuthenticatedAPI,
    ).toHaveBeenCalledTimes(1)
    expect(
      mockGetConversationFilterSummaryAuthenticatedAPI,
    ).toHaveBeenCalledWith({ workspaceId: "ws-1", unreadOnly: true })
    expect(store.getState().conversationSummary).toEqual(
      makeSummary({ total: 3 }),
    )
    vi.useRealTimers()
  })

  test("refreshConversationSummary keeps the current summary when the request fails", async () => {
    vi.useFakeTimers()
    const store = createChatStore()
    const previous = makeSummary({ total: 6 })
    store.setState({ conversationSummary: previous as never })
    mockGetConversationFilterSummaryAuthenticatedAPI.mockRejectedValue(
      new Error("boom"),
    )

    store.getState().refreshConversationSummary("ws-1")
    await vi.advanceTimersByTimeAsync(1600)

    expect(store.getState().conversationSummary).toEqual(previous)
    vi.useRealTimers()
  })

  test("updateConversation merges partial data without touching other conversations", () => {
    const store = createChatStore()
    const first = makeConversation("conv-1", new Date("2026-01-01T00:00:00Z"))
    const second = makeConversation("conv-2", new Date("2026-01-01T01:00:00Z"))
    store.setState({ conversations: [first, second] as never })

    store.getState().updateConversation("conv-2", {
      agentLastReadAt: new Date("2026-01-02T00:00:00Z"),
    })

    const conversations = store.getState().conversations
    expect(conversations[0]).toBe(first)
    expect(conversations[1]).toEqual({
      ...second,
      agentLastReadAt: new Date("2026-01-02T00:00:00Z"),
    })
  })
})
