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
import { TransferChatAction } from "../src/features/conversations/components/transfer-chat-action"
import type { ListConversationItemResource } from "../src/features/conversations/schema/resource"

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  transfer: vi.fn(),
  applyConversationAssignment: vi.fn(),
  reconcileConversationMembership: vi.fn(),
  refreshConversationSummary: vi.fn(),
  refreshConversationAssignment: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  userId: "me" as string | null,
}))
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    `${key}${values ? ` ${Object.values(values).join(" ")}` : ""}`,
}))
vi.mock(
  "@/features/conversations/actions/list-transfer-advisors.action",
  () => ({
    listTransferAdvisorsAction() {
      return
    },
  }),
)
vi.mock(
  "@/features/conversations/actions/transfer-conversation.action",
  () => ({
    transferConversationAction() {
      return
    },
  }),
)
vi.mock("next-safe-action/hooks", () => ({
  useAction: (action: { name: string }) => ({
    executeAsync: action.name.includes("list") ? mocks.list : mocks.transfer,
    isPending: false,
  }),
}))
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
  toast: { success: mocks.success, error: mocks.error },
}))

const conversation = {
  id: "chat",
  workspaceId: "workspace",
  contactId: "contact",
  assignedUserId: "me",
  assignedInboxTeamId: null,
} as ListConversationItemResource
const advisors = [
  { userId: "ana", name: "Ana García", assignedChatCount: 3 },
  { userId: "david", name: "David Echeverry", assignedChatCount: 0 },
]

describe("TransferChatAction", () => {
  let container: HTMLDivElement
  let root: Root

  const render = (item = conversation) =>
    act(() =>
      root.render(
        <TransferChatAction
          conversation={item}
          renderTrigger={({ disabled, onClick }) => (
            <button disabled={disabled} onClick={onClick} type="button">
              Open transfer
            </button>
          )}
        />,
      ),
    )
  const click = async (text: string) => {
    const button = Array.from(
      document.querySelectorAll<HTMLElement>("button,[role=radio]"),
    ).find((element) => element.textContent === text)
    expect(button, text).toBeTruthy()
    await act(async () => button?.click())
  }
  const select = async (value: string) => {
    const radio =
      document.querySelector<HTMLElement>(
        `[role=radio][data-slot=radio-group-item][value="${value}"]`,
      ) ??
      Array.from(document.querySelectorAll<HTMLElement>("[role=radio]")).find(
        (element) =>
          element
            .closest("label")
            ?.textContent?.includes(value === "ana" ? "Ana" : "David"),
      )
    expect(radio).toBeTruthy()
    await act(async () => radio?.click())
  }

  beforeEach(() => {
    vi.stubGlobal("PointerEvent", MouseEvent)
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    vi.clearAllMocks()
    mocks.userId = "me"
    mocks.list.mockResolvedValue({ data: advisors })
    mocks.transfer.mockResolvedValue({
      data: { id: "chat", assignedUserId: "ana", assignedInboxTeamId: null },
    })
    mocks.reconcileConversationMembership.mockResolvedValue(undefined)
    mocks.refreshConversationAssignment.mockResolvedValue(undefined)
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  test("loads actual advisor counts and requires a single selected recipient", async () => {
    render()
    await click("Open transfer")
    expect(document.body.textContent).toContain("chatCount 3")
    expect(document.body.textContent).toContain("chatCount 0")
    expect(
      document.querySelector<HTMLButtonElement>(
        "[role=dialog] button:last-child",
      )?.disabled,
    ).toBe(true)
    await select("ana")
    await select("david")
    expect(
      document.querySelectorAll("[role=radio][aria-checked=true]"),
    ).toHaveLength(1)
    expect(document.body.textContent).toContain("confirm David Echeverry")
    await click("cancel")
    expect(mocks.transfer).not.toHaveBeenCalled()
  })

  test("searches names without changing the selected recipient", async () => {
    render()
    await click("Open transfer")
    await select("ana")
    const input = document.querySelector<HTMLInputElement>(
      "input[placeholder=search]",
    )
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(input, "dAVid")
      input?.dispatchEvent(new Event("input", { bubbles: true }))
    })
    expect(document.querySelectorAll("[role=radio]")).toHaveLength(1)
    expect(document.body.textContent).toContain("David Echeverry")
    expect(document.body.textContent).toContain("confirm Ana García")
  })

  test("transfers only the source chat after the server confirms success", async () => {
    render()
    await click("Open transfer")
    await select("ana")
    await click("confirm Ana García")
    expect(mocks.transfer).toHaveBeenCalledExactlyOnceWith({
      conversationId: "chat",
      recipientUserId: "ana",
    })
    expect(mocks.applyConversationAssignment).toHaveBeenCalledWith({
      conversationIds: ["chat"],
      assignedUserId: "ana",
      assignedInboxTeamId: null,
      assignedBy: "me",
      currentUserId: "me",
      assignmentKind: "transfer",
    })
    expect(mocks.reconcileConversationMembership).toHaveBeenCalledWith(
      "workspace",
      ["chat"],
    )
    expect(mocks.success).toHaveBeenCalledWith("successTitle Ana García", {
      description: "successDescription Ana García",
    })
    expect(document.querySelector("[role=dialog]")).toBeNull()
  })

  test("does not submit a transfer twice while the first request is pending", async () => {
    let finish: (result: unknown) => void = () => undefined
    mocks.transfer.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    render()
    await click("Open transfer")
    await select("ana")
    await click("confirm Ana García")
    await click("confirm Ana García")
    await click("cancel")
    expect(document.querySelector("[role=dialog]")).not.toBeNull()
    expect(mocks.transfer).toHaveBeenCalledOnce()
    await act(async () => {
      finish({
        data: { id: "chat", assignedUserId: "ana", assignedInboxTeamId: null },
      })
      await Promise.resolve()
    })
    expect(mocks.applyConversationAssignment).toHaveBeenCalledOnce()
  })

  test("discards a late advisor response after cancellation", async () => {
    let finish: (result: unknown) => void = () => undefined
    mocks.list.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    render()
    await click("Open transfer")
    expect(document.body.textContent).toContain("loading")
    await click("cancel")
    await act(async () => {
      finish({ data: advisors })
      await Promise.resolve()
    })
    expect(document.querySelector("[role=dialog]")).toBeNull()
    expect(mocks.transfer).not.toHaveBeenCalled()
  })

  test("keeps ownership unchanged and refreshes after a rejected transfer", async () => {
    mocks.transfer.mockResolvedValue({ serverError: "Conflict" })
    render()
    await click("Open transfer")
    await select("ana")
    await click("confirm Ana García")
    expect(mocks.applyConversationAssignment).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalledWith("transferFailed")
    expect(mocks.refreshConversationAssignment).toHaveBeenCalledWith(
      "workspace",
      "chat",
    )
    expect(document.querySelector("[role=dialog]")).not.toBeNull()
  })

  test("reports network failures without applying ownership", async () => {
    mocks.transfer.mockRejectedValue(new Error("offline"))
    render()
    await click("Open transfer")
    await select("ana")
    await click("confirm Ana García")
    expect(mocks.error).toHaveBeenCalledWith("transferFailed")
    expect(mocks.applyConversationAssignment).not.toHaveBeenCalled()
  })

  test("allows retrying a failed advisor request without inventing zero counts", async () => {
    mocks.list.mockRejectedValueOnce(new Error("offline"))
    render()
    await click("Open transfer")
    expect(document.body.textContent).toContain("loadFailed")
    expect(document.querySelectorAll("[role=radio]")).toHaveLength(0)
    await click("retry")
    expect(document.body.textContent).toContain("Ana García")
  })

  test("does not offer transfer for another advisor or an unready session", () => {
    render({ ...conversation, assignedUserId: "other" })
    expect(container.querySelector("button")?.disabled).toBe(true)
    mocks.userId = null
    render()
    expect(container.querySelector("button")?.disabled).toBe(true)
  })

  test("remains mounted when opened from the actual attention dropdown", async () => {
    act(() =>
      root.render(
        <DropdownMenu>
          <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
          <DropdownMenuContent>
            <TransferChatAction
              conversation={conversation}
              renderTrigger={({ disabled, onClick }) => (
                <DropdownMenuItem
                  closeOnClick={false}
                  disabled={disabled}
                  onClick={onClick}
                >
                  Open transfer
                </DropdownMenuItem>
              )}
            />
          </DropdownMenuContent>
        </DropdownMenu>,
      ),
    )
    await click("Menu")
    const item = document.querySelector<HTMLElement>("[role=menuitem]")
    await act(async () => item?.click())
    expect(document.querySelector("[role=dialog]")?.textContent).toContain(
      "Ana García",
    )
  })
})
