// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import type { ListConversationItemResource } from "../src/features/conversations/schema/resource"
import { PostponedChatBar } from "../src/features/messages/components/postponed-chat-bar"

const mocks = vi.hoisted(() => ({
  executeAsync: vi.fn(),
  updateConversation: vi.fn(),
  clearPostponeNotice: vi.fn(),
  refreshConversationSummary: vi.fn(),
  reconcileConversationMembership: vi.fn().mockResolvedValue(undefined),
  success: vi.fn(),
  error: vi.fn(),
}))

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    `${key}${values ? ` ${Object.values(values).join(" ")}` : ""}`,
}))
vi.mock("next-safe-action/hooks", () => ({
  useAction: () => ({
    executeAsync: mocks.executeAsync,
    isPending: false,
  }),
}))
vi.mock(
  "@/features/conversations/actions/reactivate-conversation.action",
  () => ({ reactivateConversationAction: vi.fn() }),
)
vi.mock("@/features/chat/store/chat-store-provider", () => ({
  useChatStore: (select: (state: typeof mocks) => unknown) => select(mocks),
}))
vi.mock("sonner", () => ({
  toast: { success: mocks.success, error: mocks.error },
}))

const postponedUntil = new Date(2026, 10, 25, 15, 59)
const conversation = {
  id: "chat",
  workspaceId: "workspace",
  contactId: "contact",
  assignedUserId: "me",
  assignedInboxTeamId: null,
  postponedUntil,
} as ListConversationItemResource

describe("PostponedChatBar", () => {
  let container: HTMLDivElement
  let root: Root

  const render = (item = conversation) => {
    act(() => root.render(<PostponedChatBar conversation={item} />))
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
    mocks.executeAsync.mockResolvedValue({
      data: { id: "chat", postponedUntil: null },
    })
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.clearAllMocks()
  })

  test("shows the return time and reactivates the exact postpone", async () => {
    render()
    expect(document.body.textContent).toContain("barTitle 15:59")
    expect(document.body.textContent).toContain("barBody")

    await click("reactivate")

    expect(mocks.executeAsync).toHaveBeenCalledWith({
      conversationId: "chat",
      expectedPostponedUntil: postponedUntil,
      expectedAssignedUserId: "me",
      expectedAssignedInboxTeamId: null,
    })
    expect(mocks.updateConversation).toHaveBeenCalledWith("chat", {
      postponedUntil: null,
    })
    expect(mocks.clearPostponeNotice).toHaveBeenCalledWith("chat")
    expect(mocks.reconcileConversationMembership).toHaveBeenCalledWith(
      "workspace",
      ["chat"],
    )
    expect(mocks.refreshConversationSummary).toHaveBeenCalledWith("workspace")
    expect(mocks.success).toHaveBeenCalledWith("reactivateSuccessTitle", {
      description: "reactivateSuccessDescription",
    })
  })

  test("keeps the bar and shows an error when reactivation fails", async () => {
    mocks.executeAsync.mockResolvedValue({ serverError: "changed" })
    render()
    await click("reactivate")
    expect(mocks.updateConversation).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalledWith("reactivateFailed")
  })

  test("reactivates an unassigned chat back to Unassigned", async () => {
    render({ ...conversation, assignedUserId: null })
    expect(document.body.textContent).toContain("unassignedBarBody")
    await click("reactivate")
    expect(mocks.executeAsync).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAssignedUserId: null }),
    )
    expect(mocks.success).toHaveBeenCalledWith("reactivateSuccessTitle", {
      description: "unassignedReactivateSuccessDescription",
    })
  })
})
