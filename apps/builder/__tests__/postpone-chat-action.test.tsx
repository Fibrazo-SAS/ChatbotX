// @vitest-environment jsdom
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { PostponeChatAction } from "../src/features/conversations/components/postpone-chat-action"
import type { ListConversationItemResource } from "../src/features/conversations/schema/resource"

const mocks = vi.hoisted(() => ({
  executeAsync: vi.fn(),
  applyConversationPostpone: vi.fn(),
  setPostponeNotice: vi.fn(),
  updateConversation: vi.fn(),
  refreshConversationSummary: vi.fn(),
  refreshConversationAssignment: vi.fn().mockResolvedValue(undefined),
  error: vi.fn(),
  userId: "me" as string | null,
  pending: false,
}))

vi.mock("@chatbotx.io/ui/components/ui/dropdown-menu", () => ({
  DropdownMenuSub: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuSubTrigger: ({
    children,
    disabled,
  }: {
    children: ReactNode
    disabled?: boolean
  }) => (
    <button disabled={disabled} type="button">
      {children}
    </button>
  ),
  DropdownMenuSubContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuItem: ({
    children,
    disabled,
    onClick,
  }: {
    children: ReactNode
    disabled?: boolean
    onClick?: () => void
  }) => (
    <button disabled={disabled} onClick={onClick} type="button">
      {children}
    </button>
  ),
}))
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    `${key}${values ? ` ${Object.values(values).join(" ")}` : ""}`,
}))
vi.mock("next-safe-action/hooks", () => ({
  useAction: () => ({
    executeAsync: mocks.executeAsync,
    isPending: mocks.pending,
  }),
}))
vi.mock(
  "@/features/conversations/actions/postpone-conversation.action",
  () => ({
    postponeConversationAction: vi.fn(),
  }),
)
vi.mock("@/features/chat/store/chat-store-provider", () => ({
  useChatStore: (select: (state: typeof mocks) => unknown) => select(mocks),
}))
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    useSession: () => ({
      data: mocks.userId ? { user: { id: mocks.userId } } : null,
    }),
  },
}))
vi.mock("sonner", () => ({
  toast: { error: mocks.error },
}))

const conversation = (assignedUserId: string | null = "me") =>
  ({
    id: "chat",
    workspaceId: "workspace",
    contactId: "contact",
    assignedUserId,
    assignedInboxTeamId: null,
  }) as ListConversationItemResource

describe("PostponeChatAction", () => {
  let container: HTMLDivElement
  let root: Root

  const render = (item = conversation()) => {
    act(() => root.render(<PostponeChatAction conversation={item} />))
  }
  const click = async (text: string) => {
    const button = Array.from(document.querySelectorAll("button")).find(
      (element) => element.textContent === text,
    )
    expect(button, text).toBeDefined()
    await act(() => {
      button?.click()
    })
  }

  beforeEach(() => {
    mocks.userId = "me"
    mocks.pending = false
    mocks.executeAsync.mockResolvedValue({
      data: {
        id: "chat",
        postponedUntil: new Date(2026, 10, 25, 15, 59),
      },
    })
    mocks.refreshConversationAssignment.mockResolvedValue(undefined)
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  test("renders the four durations in order and postpones for the selected time", async () => {
    render()
    for (const hours of [1, 4, 8, 12]) {
      expect(document.body.textContent).toContain(`hour${hours}`)
    }

    await click("hour1")

    expect(mocks.executeAsync).toHaveBeenCalledOnce()
    expect(mocks.executeAsync).toHaveBeenCalledWith({
      conversationId: "chat",
      hours: 1,
      expectedAssignedUserId: "me",
      expectedAssignedInboxTeamId: null,
    })
    expect(mocks.updateConversation).toHaveBeenCalledWith("chat", {
      postponedUntil: new Date(2026, 10, 25, 15, 59),
    })
    expect(mocks.setPostponeNotice).toHaveBeenCalledWith("chat", 1)
    expect(mocks.applyConversationPostpone).toHaveBeenCalledWith({
      workspaceId: "workspace",
      conversationIds: ["chat"],
      postponedUntil: new Date(2026, 10, 25, 15, 59).toISOString(),
    })
    expect(mocks.refreshConversationSummary).toHaveBeenCalledWith("workspace")
  })

  test("offers all durations and postpones an unassigned conversation", async () => {
    render(conversation(null))
    const buttons = Array.from(container.querySelectorAll("button"))
    expect(buttons.map((button) => button.textContent)).toEqual([
      "action",
      "hour1",
      "hour4",
      "hour8",
      "hour12",
    ])
    expect(buttons.every((button) => !button.disabled)).toBe(true)

    await click("hour4")

    expect(mocks.executeAsync).toHaveBeenCalledWith({
      conversationId: "chat",
      hours: 4,
      expectedAssignedUserId: null,
      expectedAssignedInboxTeamId: null,
    })
    expect(mocks.applyConversationPostpone).toHaveBeenCalled()
  })

  test("is disabled when another advisor owns the chat", async () => {
    render(conversation("other"))
    await click("hour4")
    expect(mocks.executeAsync).not.toHaveBeenCalled()
  })

  test("keeps the row and refreshes the assignment when the action fails", async () => {
    mocks.executeAsync.mockResolvedValue({ serverError: "assignment changed" })
    render()
    await click("hour8")
    expect(mocks.applyConversationPostpone).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalledWith("failed")
    expect(mocks.refreshConversationAssignment).toHaveBeenCalledWith(
      "workspace",
      "chat",
    )
  })
})
