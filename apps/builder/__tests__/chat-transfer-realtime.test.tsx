// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, test, vi } from "vitest"
import { ChatRealtime } from "../src/features/chat/chat-realtime"

const mocks = vi.hoisted(() => ({
  socket: vi.fn(),
  success: vi.fn(),
  applyConversationAssignment: vi.fn(),
  applyConversationPostpone: vi.fn(),
  refreshConversationSummary: vi.fn(),
  reconcileConversationMembership: vi.fn().mockResolvedValue(undefined),
  reconcileConversations: vi.fn().mockResolvedValue(undefined),
  reconcileMessages: vi.fn().mockResolvedValue(undefined),
}))
vi.mock("partysocket/react", () => ({ default: mocks.socket }))
vi.mock("sonner", () => ({ toast: { success: mocks.success } }))
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }))
vi.mock("@/hooks/routing", () => ({ useWorkspaceId: () => "workspace" }))
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: { useSession: () => ({ data: { user: { id: "me" } } }) },
}))
vi.mock("@/features/tenant", () => ({
  useTenantSettings: () => ({ wsUrl: "localhost" }),
}))
vi.mock("@/features/chat/store/chat-store-provider", () => ({
  useChatStore: (select: (state: typeof mocks) => unknown) => select(mocks),
}))

describe("recipient transfer notices", () => {
  let root: ReturnType<typeof createRoot> | undefined
  let container: HTMLDivElement | undefined
  afterEach(() => {
    act(() => root?.unmount())
    container?.remove()
    vi.clearAllMocks()
  })

  function mount() {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
    act(() => root?.render(<ChatRealtime />))
    return mocks.socket.mock.calls.at(-1)?.[0] as {
      onMessage: (event: { data: string }) => void
      onOpen: () => void
    }
  }
  const assignment = {
    conversationIds: ["not-loaded"],
    assignedUserId: "me",
    assignedInboxTeamId: null,
    assignedBy: "sender",
    assignmentKind: "transfer",
    eventId: "event-1",
  }

  test("notifies a recipient without a loaded row, deduplicates delivery, and permits later transfers", () => {
    const socket = mount()
    const send = (data: typeof assignment) =>
      socket.onMessage({
        data: JSON.stringify({ eventType: "conversationAssigned", data }),
      })
    send(assignment)
    send(assignment)
    expect(mocks.success).toHaveBeenCalledOnce()
    expect(mocks.reconcileConversationMembership).toHaveBeenCalledWith(
      "workspace",
      ["not-loaded"],
    )
    send({ ...assignment, eventId: "event-2" })
    expect(mocks.success).toHaveBeenCalledTimes(2)
  })

  test("updates ownership for legacy or other-recipient events without inventing transfer notices", () => {
    const socket = mount()
    for (const data of [
      { ...assignment, assignmentKind: undefined, eventId: undefined },
      { ...assignment, assignedBy: "me" },
      { ...assignment, assignedUserId: "someone-else" },
    ]) {
      socket.onMessage({
        data: JSON.stringify({ eventType: "conversationAssigned", data }),
      })
    }
    expect(mocks.applyConversationAssignment).toHaveBeenCalledTimes(3)
    expect(mocks.success).not.toHaveBeenCalled()
  })

  test("reconciles inbox and messages on reconnect", () => {
    mount().onOpen()
    expect(mocks.reconcileConversations).toHaveBeenCalledWith("workspace")
    expect(mocks.reconcileMessages).toHaveBeenCalledWith("workspace")
  })

  test("delegates postpone changes to the store", () => {
    const socket = mount()
    const send = (changes: Record<string, unknown>) =>
      socket.onMessage({
        data: JSON.stringify({
          eventType: "conversationUpdated",
          data: { conversationIds: ["chat"], changes },
        }),
      })

    send({ postponedUntil: "2999-01-01T00:00:00.000Z" })
    expect(mocks.applyConversationPostpone).toHaveBeenCalledWith({
      workspaceId: "workspace",
      conversationIds: ["chat"],
      postponedUntil: "2999-01-01T00:00:00.000Z",
    })

    send({ postponedUntil: null })
    expect(mocks.applyConversationPostpone).toHaveBeenCalledWith({
      workspaceId: "workspace",
      conversationIds: ["chat"],
      postponedUntil: null,
    })
  })

  test("does not treat an assignment event as a postpone change", () => {
    const socket = mount()
    socket.onMessage({
      data: JSON.stringify({
        eventType: "conversationUpdated",
        data: {
          conversationIds: ["chat"],
          changes: {
            assignedUserId: "other",
            assignedInboxTeamId: null,
            postponedUntil: null,
          },
        },
      }),
    })
    expect(mocks.applyConversationPostpone).not.toHaveBeenCalled()
    expect(mocks.reconcileConversationMembership).not.toHaveBeenCalled()
  })
})
