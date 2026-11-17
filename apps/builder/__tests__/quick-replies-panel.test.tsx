import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { QuickRepliesPanel } from "../src/features/saved-replies/quick-replies-panel"

const { getAllSavedReplies, savedReplies } = vi.hoisted(() => ({
  getAllSavedReplies: vi.fn().mockResolvedValue(undefined),
  savedReplies: [
    {
      id: "1",
      name: "Welcome",
      shortcut: "hello",
      text: "Greetings there",
      scope: "mine",
      createdById: "current-user",
      imageUrl: null,
    },
    {
      id: "2",
      name: "Support",
      shortcut: "assist",
      text: "How can we help?",
      scope: "team",
      createdById: "other-user",
      imageUrl: null,
    },
    {
      id: "3",
      name: null,
      shortcut: "/old",
      text: "Previous answer",
      scope: null,
      createdById: null,
      imageUrl: null,
    },
  ],
}))

vi.mock("next-intl", () => ({
  useTranslations:
    () => (key: string, values?: { count: number; total: number }) =>
      key === "quickReplies.resultsCount" || key === "quickReplies.showingCount"
        ? `${values?.count} of ${values?.total}`
        : key,
}))
vi.mock("@/hooks/routing", () => ({ useWorkspaceId: () => "workspace-1" }))
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "current-user" } } }),
  },
}))
vi.mock("@/features/chat/store/chat-store-provider", () => ({
  useChatStore: (
    selector: (state: { activeConversationId: string }) => unknown,
  ) => selector({ activeConversationId: "conversation-1" }),
}))
vi.mock(
  "../src/features/saved-replies/provider/saved-reply-store-context",
  () => ({
    useSavedReplyStore: (selector: (state: unknown) => unknown) =>
      selector({
        savedReplies,
        isLoading: false,
        getAllSavedReplies,
        deleteSavedReply: vi.fn(),
        upsertSavedReply: vi.fn(),
      }),
  }),
)
vi.mock("next-safe-action/hooks", () => ({
  useAction: () => ({ executeAsync: vi.fn(), isPending: false }),
}))
vi.mock(
  "../src/features/saved-replies/actions/delete-saved-reply.action",
  () => ({
    deleteSavedReplyAction: vi.fn(),
  }),
)
vi.mock("../src/features/saved-replies/quick-reply-editor", () => ({
  QuickReplyEditor: ({ onCancel }: { onCancel: () => void }) => (
    <div>
      Editor
      <button onClick={onCancel} type="button">
        Cancel editor
      </button>
    </div>
  ),
}))
vi.mock("../src/features/saved-replies/quick-reply-delete-dialog", () => ({
  QuickReplyDeleteDialog: () => null,
}))
vi.mock("../src/features/saved-replies/quick-reply-preview-dialog", () => ({
  QuickReplyPreviewDialog: ({
    canUseInChat,
    onUseInChat,
    reply,
  }: {
    canUseInChat: boolean
    onUseInChat: (reply: (typeof savedReplies)[number]) => void
    reply: (typeof savedReplies)[number] | null
  }) =>
    reply ? (
      <button
        disabled={!canUseInChat}
        onClick={() => onUseInChat(reply)}
        type="button"
      >
        Stage preview
      </button>
    ) : null,
}))

describe("QuickRepliesPanel", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    getAllSavedReplies.mockClear()
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  const findButton = (container: HTMLElement, text: string) => {
    const button = Array.from(container.querySelectorAll("button")).find(
      (item) => item.textContent.includes(text),
    )
    if (!button) {
      throw new Error(`Missing button: ${text}`)
    }
    return button
  }

  const click = (button: HTMLElement) => {
    act(() => button.click())
  }

  test("searches name, shortcut, and message, and keeps legacy replies in All only", () => {
    act(() => root.render(<QuickRepliesPanel />))
    expect(container.textContent).toContain("quickReplies.subtitle")
    expect(findButton(container, "quickReplies.all 3")).toBeTruthy()
    expect(findButton(container, "quickReplies.mine 1")).toBeTruthy()
    expect(findButton(container, "quickReplies.teamFilter 1")).toBeTruthy()
    expect(
      container.querySelector(
        "fieldset[aria-label='quickReplies.scopeFilter']",
      ),
    ).toBeTruthy()
    const table = container.querySelector("table")
    expect(table?.querySelector("thead")?.textContent).toContain(
      "actions.actions",
    )
    expect(
      table?.querySelector("tbody tr td:nth-child(4) span")?.className,
    ).toContain("rounded-full")
    expect(table?.parentElement?.nextElementSibling?.textContent).toContain(
      "3 of 3",
    )

    click(findButton(container, "quickReplies.mine 1"))
    expect(container.textContent).toContain("Welcome")
    expect(container.textContent).not.toContain("Previous answer")

    click(findButton(container, "quickReplies.all 3"))
    expect(container.textContent).toContain("Previous answer")
    expect(container.textContent).toContain("quickReplies.legacy")

    const search = container.querySelector<HTMLInputElement>(
      "input[aria-label='quickReplies.searchPlaceholder']",
    )
    const inputValueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    )?.set
    for (const [query, match] of [
      ["welcome", "Welcome"],
      ["hello", "Welcome"],
      ["greetings", "Welcome"],
      ["old", "Previous answer"],
    ] as const) {
      act(() => {
        inputValueSetter?.call(search, query)
        search?.dispatchEvent(new Event("input", { bubbles: true }))
      })
      expect(container.textContent).toContain("1 of 3")
      expect(container.textContent).toContain(match)
    }
  })

  test("preview stages a reply through the callback instead of sending", () => {
    const onStageReply = vi.fn()
    act(() => root.render(<QuickRepliesPanel onStageReply={onStageReply} />))
    const viewButton = container.querySelector<HTMLButtonElement>(
      "button[title='actions.view']",
    )
    if (!viewButton) {
      throw new Error("Missing view button")
    }
    click(viewButton)
    click(findButton(container, "Stage preview"))
    expect(onStageReply).toHaveBeenCalledWith(savedReplies[0])
    expect(container.textContent).not.toContain("Stage preview")
  })

  test("only shows delete for replies created by the current user", () => {
    act(() => root.render(<QuickRepliesPanel />))

    const rows = Array.from(container.querySelectorAll("tbody tr"))
    expect(
      rows[0]?.querySelector("button[title='actions.delete']"),
    ).toBeTruthy()
    expect(rows[1]?.querySelector("button[title='actions.delete']")).toBeNull()
    expect(rows[2]?.querySelector("button[title='actions.delete']")).toBeNull()
  })

  test("manageSavedReplies extends deletion to shared and legacy replies", () => {
    act(() => root.render(<QuickRepliesPanel canManageSavedReplies />))

    const rows = Array.from(container.querySelectorAll("tbody tr"))
    expect(
      rows[0]?.querySelector("button[title='actions.delete']"),
    ).toBeTruthy()
    expect(
      rows[1]?.querySelector("button[title='actions.delete']"),
    ).toBeTruthy()
    expect(
      rows[2]?.querySelector("button[title='actions.delete']"),
    ).toBeTruthy()
  })

  test("disables preview use without a staging callback", () => {
    act(() => root.render(<QuickRepliesPanel />))
    const viewButton = container.querySelector<HTMLButtonElement>(
      "button[title='actions.view']",
    )
    if (!viewButton) {
      throw new Error("Missing view button")
    }
    click(viewButton)
    expect(findButton(container, "Stage preview").disabled).toBe(true)
  })

  test("keeps the list visible and opens the editor inside the table row", () => {
    act(() => root.render(<QuickRepliesPanel />))

    const editButton = container.querySelector<HTMLButtonElement>(
      "button[title='actions.edit']",
    )
    if (!editButton) {
      throw new Error("Missing edit button")
    }
    click(editButton)

    const table = container.querySelector("table")
    expect(table?.textContent).toContain("Welcome")
    expect(table?.textContent).toContain("Editor")
  })

  test("opens a new editor above the saved replies without replacing the list", () => {
    act(() => root.render(<QuickRepliesPanel />))
    click(findButton(container, "quickReplies.newReply"))

    const table = container.querySelector("table")
    expect(table?.textContent).toContain("Editor")
    expect(table?.textContent).toContain("Welcome")
  })

  test("keeps an inline draft mounted until it is cancelled", () => {
    act(() => root.render(<QuickRepliesPanel />))
    const editButton = container.querySelector<HTMLButtonElement>(
      "button[title='actions.edit']",
    )
    if (!editButton) {
      throw new Error("Missing edit button")
    }
    click(editButton)

    const search = container.querySelector<HTMLInputElement>(
      "input[aria-label='quickReplies.searchPlaceholder']",
    )
    expect(search?.disabled).toBe(true)
    expect(findButton(container, "quickReplies.mine 1").disabled).toBe(true)
    expect(findButton(container, "quickReplies.newReply").disabled).toBe(true)
    expect(editButton.disabled).toBe(true)
    expect(
      container.querySelector("tbody tr")?.nextElementSibling?.textContent,
    ).toContain("Editor")

    click(findButton(container, "Cancel editor"))
    expect(search?.disabled).toBe(false)
    expect(findButton(container, "quickReplies.mine 1").disabled).toBe(false)
    expect(container.textContent).not.toContain("Cancel editor")
  })
})
