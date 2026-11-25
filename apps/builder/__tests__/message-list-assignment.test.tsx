// @vitest-environment jsdom
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { MessageList } from "../src/features/messages/message-list"

const mocks = vi.hoisted(() => ({
  assignedUserId: "other" as string | null,
  assignedInboxTeamId: null as string | null,
  retryBind: vi.fn(),
  retryAction: vi.fn(),
  retryOptions: {} as {
    onError?: (event: {
      error: { serverError: string }
      input: { id: string }
    }) => void
  },
  refreshConversationAssignment: vi.fn(),
  error: vi.fn(),
}))
vi.mock("@/hooks/routing", () => ({ useWorkspaceId: () => "workspace" }))
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }))
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: { useSession: () => ({ data: { user: { id: "me" } } }) },
}))
vi.mock("@/features/chat/store/chat-store-provider", () => ({
  useChatStore: (select: (state: unknown) => unknown) =>
    select({
      messages: [
        {
          id: "message",
          conversationId: "chat",
          messageType: "outgoing",
          contentAttributes: null,
          contactInboxId: "inbox",
          createdAt: new Date(),
        },
      ],
      loadMoreMessages: vi.fn(),
      activeConversationId: "chat",
      conversations: [
        {
          id: "chat",
          assignedUserId: mocks.assignedUserId,
          assignedInboxTeamId: mocks.assignedInboxTeamId,
          contactInboxes: [],
        },
      ],
      refreshConversationAssignment: mocks.refreshConversationAssignment,
    }),
}))
vi.mock("@/features/messages/actions/retry-message.action", () => ({
  retryMessageAction: { bind: mocks.retryBind },
}))
vi.mock("@/features/messages/actions/delete-message.action", () => ({
  deleteMessageAction: vi.fn(),
}))
vi.mock("@/features/messages/actions/edit-message.action", () => ({
  editMessageAction: vi.fn(),
}))
vi.mock("@/features/messages/actions/change-message-attributes.action", () => ({
  changeMessageAttributesAction: vi.fn(),
}))
vi.mock("next-safe-action/hooks", () => ({
  useAction: (action: unknown, options: typeof mocks.retryOptions) => {
    if (action === mocks.retryAction) {
      mocks.retryOptions = options
    }
    return { execute: vi.fn(), isExecuting: false }
  },
}))
vi.mock("@/features/conversations/components/conversation-info", () => ({
  ConversationInfo: () => null,
}))
vi.mock("react-virtuoso", () => ({
  Virtuoso: ({
    data,
    itemContent,
  }: {
    data: { id: string }[]
    itemContent: (index: number, item: { id: string }) => ReactNode
  }) => data.map((item, index) => itemContent(index, item)),
}))
vi.mock("@/features/messages/components/message-item", () => ({
  MessageItem: ({ onRetryMessage }: { onRetryMessage?: () => void }) => (
    <button disabled={!onRetryMessage} type="button">
      Retry
    </button>
  ),
}))
vi.mock("sonner", () => ({ toast: { error: mocks.error } }))

describe("message retry assignment UI", () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    mocks.assignedUserId = "other"
    mocks.assignedInboxTeamId = null
    mocks.retryBind.mockReturnValue(mocks.retryAction)
    mocks.refreshConversationAssignment.mockResolvedValue(undefined)
    container = document.createElement("div")
    root = createRoot(container)
  })
  afterEach(() => act(() => root.unmount()))

  test("binds the workspace and disables retries while another advisor handles the chat", () => {
    act(() => root.render(<MessageList />))
    expect(mocks.retryBind).toHaveBeenCalledWith(null, "workspace")
    expect(container.querySelector("button")?.disabled).toBe(true)
  })

  test.each([
    "mine",
    "team",
    "unassigned",
  ])("allows retry callbacks when %s", (kind) => {
    mocks.assignedUserId = kind === "mine" ? "me" : null
    mocks.assignedInboxTeamId = kind === "team" ? "team" : null
    act(() => root.render(<MessageList />))
    expect(container.querySelector("button")?.disabled).toBe(false)
  })

  test("translates an ownership rejection and refreshes the source conversation", () => {
    act(() => root.render(<MessageList />))
    act(() =>
      mocks.retryOptions.onError?.({
        error: { serverError: "Conversation is assigned to another agent" },
        input: { id: "message" },
      }),
    )
    expect(mocks.error).toHaveBeenCalledWith(
      "takeChat.assignedToAnotherAgentError",
    )
    expect(mocks.refreshConversationAssignment).toHaveBeenCalledWith(
      "workspace",
      "chat",
    )
  })
})
