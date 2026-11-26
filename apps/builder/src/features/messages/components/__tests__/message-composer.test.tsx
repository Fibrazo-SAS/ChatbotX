// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { MessageComposer } from "../message-composer"

const mocks = vi.hoisted(() => ({
  userId: "me" as string | null,
  activeConversationId: "chat",
  assignmentNotices: {} as Record<string, string>,
  transferNotices: {} as Record<string, string>,
  retained: false,
  assignedUserId: "other" as string | null,
  assignedInboxTeamId: null as string | null,
  assignedUser: { id: "other", name: "Previous resource name" },
  options: [{ value: "u_other", label: "Another advisor" }],
  inputProps: vi.fn(),
}))

vi.mock("next-intl", () => ({
  useTranslations:
    (namespace: string) => (key: string, values?: { advisor: string }) =>
      `${namespace === "transferChat" ? "transferChat." : ""}${values ? `${key}: ${values.advisor}` : key}`,
}))
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    useSession: () => ({
      data: mocks.userId ? { user: { id: mocks.userId } } : null,
    }),
  },
}))
vi.mock("@/features/chat/store/chat-store-provider", () => ({
  useChatStore: (selector: (state: unknown) => unknown) =>
    selector({
      activeConversationId: mocks.activeConversationId,
      conversations: mocks.retained
        ? []
        : [
            {
              id: "chat",
              assignedUserId: mocks.assignedUserId,
              assignedInboxTeamId: mocks.assignedInboxTeamId,
              assignedUser: mocks.assignedUser,
            },
          ],
      assignmentNotices: mocks.assignmentNotices,
      transferNotices: mocks.transferNotices,
      activeConversationDetail: mocks.retained
        ? {
            id: "chat",
            assignedUserId: mocks.assignedUserId,
            assignedInboxTeamId: mocks.assignedInboxTeamId,
            assignedUser: mocks.assignedUser,
          }
        : null,
    }),
}))
vi.mock("@/features/users/provider/user-hook", () => ({
  useContactAssigneeOptions: () => mocks.options,
}))
vi.mock("../message-input", () => ({
  MessageInput: (props: unknown) => {
    mocks.inputProps(props)
    return <textarea aria-label="Composer" />
  },
}))
vi.mock("../postponed-chat-bar", () => ({
  PostponedChatBar: () => <div data-testid="postponed-bar" />,
}))

describe("MessageComposer ownership gate", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    mocks.userId = "me"
    mocks.activeConversationId = "chat"
    mocks.assignedUserId = "other"
    mocks.assignedInboxTeamId = null
    mocks.assignmentNotices = {}
    mocks.transferNotices = {}
    mocks.retained = false
    mocks.options = [{ value: "u_other", label: "Another advisor" }]
    mocks.assignedUser = { id: "other", name: "Previous resource name" }
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  test("replaces every composer control with the other advisor notice", () => {
    act(() => root.render(<MessageComposer />))
    expect(container.textContent).toContain("blockedTitle: Another advisor")
    expect(container.textContent).toContain("blockedBody")
    expect(container.querySelector("textarea, button, input")).toBeNull()
    expect(mocks.inputProps).not.toHaveBeenCalled()
  })

  test("shows the takeover copy only for a notice matching the current owner", () => {
    mocks.assignmentNotices = { chat: "other" }
    act(() => root.render(<MessageComposer />))
    expect(container.textContent).toContain("takenTitle: Another advisor")
    expect(container.textContent).toContain("takenBody")
    mocks.assignmentNotices = { chat: "old-owner" }
    act(() => root.render(<MessageComposer />))
    expect(container.textContent).toContain("blockedTitle")
  })

  test("keeps the transferred chat blocked after its personal-inbox row disappears", () => {
    mocks.retained = true
    mocks.transferNotices = { chat: "other" }
    act(() => root.render(<MessageComposer />))
    expect(container.textContent).toContain(
      "transferChat.blockedTitle: Another advisor",
    )
    expect(container.textContent).toContain("transferChat.blockedBody")
    expect(container.querySelector("textarea, button, input")).toBeNull()
    mocks.transferNotices = { chat: "old-owner" }
    act(() => root.render(<MessageComposer />))
    expect(container.textContent).not.toContain("transferChat.")
  })

  test.each([
    "mine",
    "unassigned",
    "team",
  ])("keeps the composer and forwards its callbacks when %s", (kind) => {
    mocks.assignedUserId = kind === "mine" ? "me" : null
    mocks.assignedInboxTeamId = kind === "team" ? "team" : null
    const onStaged = vi.fn()
    act(() => root.render(<MessageComposer onStaged={onStaged} />))
    expect(container.querySelector("textarea")).not.toBeNull()
    expect(mocks.inputProps).toHaveBeenCalledWith(
      expect.objectContaining({ onStaged }),
    )
  })

  test("uses the assigned resource name if the members list is unavailable", () => {
    mocks.options = []
    act(() => root.render(<MessageComposer />))
    expect(container.textContent).toContain("Previous resource name")
  })

  test("does not use a stale resource name for a different assignee", () => {
    mocks.options = []
    mocks.assignedUser = { id: "old-owner", name: "Stale advisor" }
    act(() => root.render(<MessageComposer />))
    expect(container.textContent).toContain("advisorFallback")
    expect(container.textContent).not.toContain("Stale advisor")
  })

  test("does not mount the composer before the session or conversation is ready", () => {
    mocks.userId = null
    act(() => root.render(<MessageComposer />))
    expect(container.textContent).toBe("")
    mocks.userId = "me"
    mocks.activeConversationId = "unloaded"
    act(() => root.render(<MessageComposer />))
    expect(container.textContent).toBe("")
  })
})
