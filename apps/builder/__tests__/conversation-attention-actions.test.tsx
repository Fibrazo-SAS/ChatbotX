// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { AssignQueueAction } from "../src/features/conversations/components/assign-queue-action"
import { ReleaseChatAction } from "../src/features/conversations/components/release-chat-action"
import type { ListConversationItemResource } from "../src/features/conversations/schema/resource"

const mocks = vi.hoisted(() => ({
  release: vi.fn(),
  queue: vi.fn(),
  applyConversationAssignment: vi.fn(),
  reconcileConversationMembership: vi.fn().mockResolvedValue(undefined),
  refreshConversationSummary: vi.fn(),
  refreshConversationAssignment: vi.fn().mockResolvedValue(undefined),
  success: vi.fn(),
  error: vi.fn(),
  userId: "me" as string | null,
  options: [
    { value: "t_team1", label: "Soporte" },
    { value: "t_team2", label: "Ventas" },
  ] as Array<{ value: string; label: string }>,
}))

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    `${key}${values ? ` ${Object.values(values).join(" ")}` : ""}`,
}))
vi.mock("next-safe-action/hooks", () => ({
  useAction: (action: { name: string }) => ({
    executeAsync: action.name.includes("assign") ? mocks.queue : mocks.release,
    isPending: false,
  }),
}))
vi.mock("@/features/conversations/actions/release-conversation.action", () => ({
  releaseConversationAction() {
    return
  },
}))
vi.mock(
  "@/features/conversations/actions/assign-conversation-queue.action",
  () => ({
    assignConversationQueueAction() {
      return
    },
  }),
)
vi.mock("@/features/chat/store/chat-store-provider", () => ({
  useChatStore: (select: (state: typeof mocks) => unknown) => select(mocks),
}))
vi.mock("@/features/users/provider/user-hook", () => ({
  useContactAssigneeOptions: () => mocks.options,
}))
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    useSession: () => ({
      data: mocks.userId ? { user: { id: mocks.userId } } : null,
    }),
  },
}))
vi.mock("sonner", () => ({
  toast: { success: mocks.success, error: mocks.error },
}))

const conversation = (assignedUserId: string | null = "me") =>
  ({
    id: "chat",
    workspaceId: "workspace",
    contactId: "contact",
    assignedUserId,
    assignedInboxTeamId: null,
  }) as ListConversationItemResource

describe("attention menu actions", () => {
  let container: HTMLDivElement
  let root: Root

  const click = async (text: string) => {
    const element = Array.from(
      document.querySelectorAll<HTMLElement>("button,[role=radio],label"),
    ).find((item) => item.textContent === text)
    expect(element, text).toBeDefined()
    await act(() => {
      element?.click()
    })
  }

  const renderRelease = (item = conversation()) =>
    act(() =>
      root.render(
        <ReleaseChatAction
          conversation={item}
          renderTrigger={({ disabled, onClick }) => (
            <button disabled={disabled} onClick={onClick} type="button">
              Release
            </button>
          )}
        />,
      ),
    )

  const renderQueue = (item = conversation()) =>
    act(() =>
      root.render(
        <AssignQueueAction
          conversation={item}
          renderTrigger={({ disabled, onClick }) => (
            <button disabled={disabled} onClick={onClick} type="button">
              Open queue
            </button>
          )}
        />,
      ),
    )

  beforeEach(() => {
    vi.stubGlobal("PointerEvent", MouseEvent)
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    vi.clearAllMocks()
    mocks.userId = "me"
    mocks.options = [
      { value: "t_team1", label: "Soporte" },
      { value: "t_team2", label: "Ventas" },
    ]
    mocks.release.mockResolvedValue({ data: { id: "chat" } })
    mocks.queue.mockResolvedValue({ data: { id: "chat" } })
    mocks.refreshConversationAssignment.mockResolvedValue(undefined)
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  test("release calls the scoped action and clears the assignment locally", async () => {
    renderRelease()
    await click("Release")

    expect(mocks.release).toHaveBeenCalledWith({
      conversationId: "chat",
      expectedAssignedUserId: "me",
      expectedAssignedInboxTeamId: null,
    })
    expect(mocks.applyConversationAssignment).toHaveBeenCalledWith({
      conversationIds: ["chat"],
      assignedUserId: null,
      assignedInboxTeamId: null,
      assignedBy: "me",
      currentUserId: "me",
      assignmentKind: "release",
    })
    expect(mocks.refreshConversationSummary).toHaveBeenCalledWith("workspace")
    expect(mocks.success).toHaveBeenCalledWith("successTitle", {
      description: "successDescription",
    })
  })

  test("release is disabled for another advisor's chat", async () => {
    renderRelease(conversation("other"))
    await click("Release")
    expect(mocks.release).not.toHaveBeenCalled()
  })

  test("queue assigns the selected inbox team and updates the local assignment", async () => {
    renderQueue()
    await click("Open queue")
    expect(document.body.textContent).toContain("Soporte")

    const radio = Array.from(
      document.querySelectorAll<HTMLElement>("[role=radio]"),
    ).find((element) =>
      element.closest("label")?.textContent?.includes("Soporte"),
    )
    expect(radio).toBeDefined()
    await act(() => radio?.click())
    await click("confirm Soporte")

    expect(mocks.queue).toHaveBeenCalledWith({
      conversationId: "chat",
      inboxTeamId: "team1",
      expectedAssignedUserId: "me",
      expectedAssignedInboxTeamId: null,
    })
    expect(mocks.applyConversationAssignment).toHaveBeenCalledWith({
      conversationIds: ["chat"],
      assignedUserId: null,
      assignedInboxTeamId: "team1",
      assignedBy: "me",
      currentUserId: "me",
      assignmentKind: "queue",
    })
    expect(mocks.success).toHaveBeenCalledWith("successTitle", {
      description: "successDescription Soporte",
    })
  })

  test("queue shows an empty state when the workspace has no teams", async () => {
    mocks.options = []
    renderQueue()
    await click("Open queue")
    expect(document.body.textContent).toContain("empty")
    expect(mocks.queue).not.toHaveBeenCalled()
  })
})
