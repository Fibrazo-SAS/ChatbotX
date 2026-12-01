// @vitest-environment jsdom
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@chatbotx.io/ui/components/ui/dropdown-menu"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { TakeChatAction } from "../src/features/conversations/components/take-chat-action"
import type { ListConversationItemResource } from "../src/features/conversations/schema/resource"

const mocks = vi.hoisted(() => ({
  executeAsync: vi.fn(),
  setAssignee: vi.fn(),
  refreshConversationSummary: vi.fn(),
  refreshConversationAssignment: vi.fn().mockResolvedValue(undefined),
  reconcileConversationMembership: vi.fn().mockResolvedValue(undefined),
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  userId: "me" as string | null,
  pending: false,
}))

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    `${key}${values ? ` ${Object.values(values).join(" ")}` : ""}`,
}))
vi.mock("next-safe-action/hooks", () => ({
  useAction: () => ({
    executeAsync: mocks.executeAsync,
    isPending: mocks.pending,
  }),
}))
vi.mock("@/features/conversations/actions/take-conversation.action", () => ({
  takeConversationAction: vi.fn(),
}))
vi.mock("@/features/chat/store/chat-store-provider", () => ({
  useChatStore: (select: (state: typeof mocks) => unknown) => select(mocks),
}))
vi.mock("@/features/users/provider/user-hook", () => ({
  useContactAssigneeOptions: () => [
    { value: "u_other", label: "Other advisor" },
  ],
}))
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    useSession: () => ({
      data: mocks.userId ? { user: { id: mocks.userId } } : null,
    }),
  },
}))
vi.mock("sonner", () => ({
  toast: {
    success: mocks.success,
    error: mocks.error,
    warning: mocks.warning,
  },
}))

const conversation = (assignedUserId: string | null = "other") =>
  ({
    id: "chat",
    contactId: "contact",
    workspaceId: "workspace",
    assignedUserId,
    assignedInboxTeamId: null,
    assignedUser: null,
    contact: { fullName: "Customer" },
  }) as ListConversationItemResource

describe("TakeChatAction", () => {
  let container: HTMLDivElement
  let root: Root

  const render = (item = conversation()) => {
    act(() =>
      root.render(
        <TakeChatAction
          conversation={item}
          renderTrigger={({ disabled, onClick }) => (
            <button disabled={disabled} onClick={onClick} type="button">
              Take
            </button>
          )}
        />,
      ),
    )
  }
  const click = async (label: string) => {
    const button = Array.from(document.querySelectorAll("button")).find(
      (item) => item.textContent === label,
    )
    expect(button).toBeDefined()
    await act(() => {
      button?.click()
    })
  }

  beforeEach(() => {
    mocks.userId = "me"
    mocks.pending = false
    mocks.executeAsync.mockResolvedValue({})
    mocks.refreshConversationAssignment.mockResolvedValue(undefined)
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  test("asks before replacing another advisor and cancel has no side effects", async () => {
    render()
    await click("Take")
    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog?.textContent).toContain("dialogTitle Other advisor")
    expect(dialog?.textContent).toContain(
      "dialogDescription Other advisor Customer",
    )
    expect(mocks.executeAsync).not.toHaveBeenCalled()
    await click("cancel")
    expect(mocks.setAssignee).not.toHaveBeenCalled()
    expect(mocks.executeAsync).not.toHaveBeenCalled()
  })

  test("keeps confirmation mounted when invoked from the real dropdown menu", async () => {
    act(() =>
      root.render(
        <DropdownMenu>
          <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
          <DropdownMenuContent>
            <TakeChatAction
              conversation={conversation()}
              renderTrigger={({ disabled, onClick }) => (
                <DropdownMenuItem
                  closeOnClick={false}
                  disabled={disabled}
                  onClick={onClick}
                >
                  Take
                </DropdownMenuItem>
              )}
            />
          </DropdownMenuContent>
        </DropdownMenu>,
      ),
    )
    await click("Menu")
    const item = document.querySelector<HTMLElement>('[role="menuitem"]')
    expect(item).not.toBeNull()
    await act(() => item?.click())
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "dialogTitle Other advisor",
    )
    await click("confirm")
    expect(mocks.executeAsync).toHaveBeenCalledOnce()
    expect(mocks.setAssignee).toHaveBeenCalledWith("u_me", "chat")
  })

  test("confirms using the real assignment action before updating the source chat", async () => {
    render()
    await click("Take")
    await click("confirm")
    expect(mocks.executeAsync).toHaveBeenCalledExactlyOnceWith({
      conversationId: "chat",
      expectedAssignedUserId: "other",
      expectedAssignedInboxTeamId: null,
    })
    expect(mocks.setAssignee).toHaveBeenCalledWith("u_me", "chat")
    expect(mocks.refreshConversationSummary).toHaveBeenCalledWith("workspace")
    expect(mocks.success).toHaveBeenCalledWith("successTitle", {
      description: "successDescription Other advisor Customer",
      duration: 6000,
    })
  })

  test("does not change ownership when the server rejects confirmation", async () => {
    mocks.executeAsync.mockResolvedValue({ serverError: "Rejected" })
    render()
    await click("Take")
    await click("confirm")
    expect(mocks.error).toHaveBeenCalledWith("Rejected")
    expect(mocks.refreshConversationAssignment).toHaveBeenCalledWith(
      "workspace",
      "chat",
    )
    expect(mocks.setAssignee).not.toHaveBeenCalled()
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  })

  test("handles a failed request without enabling the composer", async () => {
    mocks.executeAsync.mockRejectedValue(new Error("offline"))
    render()
    await click("Take")
    await click("confirm")
    expect(mocks.error).toHaveBeenCalledWith("assignmentChanged")
    expect(mocks.refreshConversationAssignment).toHaveBeenCalledWith(
      "workspace",
      "chat",
    )
    expect(mocks.setAssignee).not.toHaveBeenCalled()
  })

  test.each([
    "rejection",
    "network",
  ])("keeps a failed %s take blocked even when assignment recovery is offline", async (kind) => {
    if (kind === "rejection") {
      mocks.executeAsync.mockResolvedValue({ serverError: "Rejected" })
    } else {
      mocks.executeAsync.mockRejectedValue(new Error("offline"))
    }
    mocks.refreshConversationAssignment.mockRejectedValue(
      new Error("refresh offline"),
    )
    render()
    await click("Take")
    await click("confirm")
    expect(mocks.setAssignee).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  })

  test("keeps a confirmed take successful when membership reconciliation fails", async () => {
    mocks.reconcileConversationMembership.mockRejectedValueOnce(
      new Error("offline"),
    )
    render(conversation(null))
    await click("Take")
    expect(mocks.setAssignee).toHaveBeenCalledWith("u_me", "chat")
    expect(mocks.success).toHaveBeenCalled()
    expect(mocks.error).not.toHaveBeenCalled()
  })

  test.each([
    "unassigned",
    "team",
  ])("takes %s directly without claiming to notify a previous advisor", async (kind) => {
    const item = conversation(null)
    if (kind === "team") {
      item.assignedInboxTeamId = "team"
    }
    render(item)
    await click("Take")
    expect(mocks.executeAsync).toHaveBeenCalledOnce()
    expect(mocks.success).toHaveBeenCalledWith("successTitle", {
      description: "successDescriptionNoPrevious Customer",
      duration: 6000,
    })
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  test("disables taking a chat already owned by the current user", () => {
    render(conversation("me"))
    expect(container.querySelector("button")?.disabled).toBe(true)
  })

  test("disables taking before session readiness and while pending", () => {
    mocks.userId = null
    render()
    expect(container.querySelector("button")?.disabled).toBe(true)
    mocks.userId = "me"
    mocks.pending = true
    render()
    expect(container.querySelector("button")?.disabled).toBe(true)
  })

  test("asks the advisor to review changed ownership instead of silently replacing a new owner", async () => {
    render()
    await click("Take")
    render(conversation("new-owner"))
    await click("confirm")
    expect(mocks.executeAsync).not.toHaveBeenCalled()
    expect(mocks.warning).toHaveBeenCalledWith("assignmentChanged")
    expect(mocks.refreshConversationAssignment).toHaveBeenCalledWith(
      "workspace",
      "chat",
    )
  })

  test("prevents duplicate submissions before React renders pending state", async () => {
    let finish: ((value: object) => void) | undefined
    mocks.executeAsync.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    render(conversation(null))
    await click("Take")
    await click("Take")
    expect(mocks.executeAsync).toHaveBeenCalledOnce()
    await act(async () => finish?.({}))
  })
})
