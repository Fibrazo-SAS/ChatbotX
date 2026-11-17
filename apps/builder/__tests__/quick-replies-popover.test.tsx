import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { QuickRepliesPopover } from "../src/features/saved-replies/quick-replies-popover"
import SavedReplyManage from "../src/features/saved-replies/saved-reply-manage"

const { getAllSavedReplies, replies } = vi.hoisted(() => ({
  getAllSavedReplies: vi.fn(),
  replies: [
    { id: "1", shortcut: "hi", name: "Hello", text: "Welcome" },
    { id: "2", shortcut: "higher", name: "Long greeting", text: "Greetings" },
    { id: "3", shortcut: "otherhi", name: "Hidden", text: "hi there" },
    { id: "4", shortcut: "/legacy", name: "Legacy", text: "Old" },
  ],
}))

vi.mock("next-intl", () => ({
  useTranslations:
    () => (key: string, values?: { count: number; total: number }) =>
      key === "quickReplies.resultsCount"
        ? `${values?.count} of ${values?.total} replies`
        : key,
}))
vi.mock(
  "../src/features/saved-replies/provider/saved-reply-store-context",
  () => ({
    useSavedReplyStore: (selector: (state: unknown) => unknown) =>
      selector({ savedReplies: replies, isLoading: false, getAllSavedReplies }),
  }),
)
vi.mock("@chatbotx.io/ui/components/ui/popover", () => ({
  Popover: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PopoverTrigger: ({ render }: { render: React.ReactNode }) => render,
  PopoverContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}))

let container: HTMLDivElement | null = null
let root: Root | null = null

const renderComponent = (ui: React.ReactElement) => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root?.render(ui))
  return container
}

beforeEach(() => {
  ;(
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true
  getAllSavedReplies.mockClear()
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => {
  if (root) {
    act(() => root?.unmount())
  }
  container?.remove()
  container = null
  root = null
})

describe("QuickRepliesPopover", () => {
  test("matches shortcut prefixes only and stages keyboard selection without sending", () => {
    const onSelect = vi.fn()
    const el = renderComponent(
      <QuickRepliesPopover
        inputValue="/hi"
        onManage={vi.fn()}
        onSelect={onSelect}
      >
        <input aria-label="Composer" />
      </QuickRepliesPopover>,
    )

    expect(getAllSavedReplies).toHaveBeenCalled()
    expect(el.textContent).toContain("2 of 4 replies")
    expect(el.textContent).not.toContain("Hidden")
    const input = el.querySelector("input")
    act(() => {
      input?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
      )
    })
    act(() => {
      input?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      )
    })
    expect(onSelect).toHaveBeenCalledWith(replies[1])
  })

  test("matches legacy shortcuts stored with a leading slash", () => {
    const onSelect = vi.fn()
    const el = renderComponent(
      <QuickRepliesPopover
        inputValue="/LEG"
        onManage={vi.fn()}
        onSelect={onSelect}
      >
        <input aria-label="Composer" />
      </QuickRepliesPopover>,
    )

    expect(el.textContent).toContain("1 of 4 replies")
    expect(el.textContent).toContain("Legacy")
    act(() => {
      el.querySelector("input")?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      )
    })
    expect(onSelect).toHaveBeenCalledWith(replies[3])
  })

  test("inserts with Tab and displays keyboard help", () => {
    const onSelect = vi.fn()
    const el = renderComponent(
      <QuickRepliesPopover
        inputValue="/hi"
        onManage={vi.fn()}
        onSelect={onSelect}
      >
        <input aria-label="Composer" />
      </QuickRepliesPopover>,
    )
    const input = el.querySelector("input")

    expect(el.textContent).toContain("quickReplies.keyboardNavigate")
    expect(el.textContent).toContain("quickReplies.keyboardInsert")
    expect(el.textContent).toContain("quickReplies.keyboardClose")

    act(() => {
      input?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
      )
    })
    expect(onSelect).toHaveBeenCalledWith(replies[0])
  })

  test("Escape closes the slash menu without selecting or sending", () => {
    const onSelect = vi.fn()
    const el = renderComponent(
      <QuickRepliesPopover
        inputValue="/hi"
        onManage={vi.fn()}
        onSelect={onSelect}
      >
        <input aria-label="Composer" />
      </QuickRepliesPopover>,
    )
    const input = el.querySelector("input")

    act(() => {
      input?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      )
    })
    act(() => {
      input?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      )
    })
    expect(onSelect).not.toHaveBeenCalled()
  })

  test("opens the management tab from the footer", () => {
    const onManage = vi.fn()
    const el = renderComponent(
      <QuickRepliesPopover
        inputValue="/"
        onManage={onManage}
        onSelect={vi.fn()}
      >
        <input aria-label="Composer" />
      </QuickRepliesPopover>,
    )
    const footer = Array.from(el.querySelectorAll("button")).find(
      (button) => button.textContent === "quickReplies.manageReplies",
    )
    act(() => footer?.click())
    expect(onManage).toHaveBeenCalledOnce()
  })
})

test("composer palette stages a reply instead of invoking a send action", () => {
  const onStageReply = vi.fn()
  const el = renderComponent(<SavedReplyManage onStageReply={onStageReply} />)
  const first = Array.from(el.querySelectorAll("button")).find((button) =>
    button.textContent?.includes("Welcome"),
  )
  act(() => first?.click())
  expect(onStageReply).toHaveBeenCalledWith(replies[0])
})
