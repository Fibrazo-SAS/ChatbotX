// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import type { ListConversationItemResource } from "../src/features/conversations/schema/resource"
import { PostponeNotice } from "../src/features/messages/components/postpone-notice"

const mocks = vi.hoisted(() => ({
  postponeNotices: {} as Record<string, 1 | 4 | 8 | 12>,
}))

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    `${key}${values ? ` ${Object.values(values).join(" ")}` : ""}`,
}))
vi.mock("@/features/chat/store/chat-store-provider", () => ({
  useChatStore: (select: (state: typeof mocks) => unknown) => select(mocks),
}))

const conversation = (postponedUntil: Date) =>
  ({
    id: "chat",
    assignedUserId: "me",
    postponedUntil,
  }) as ListConversationItemResource

describe("PostponeNotice", () => {
  let container: HTMLDivElement
  let root: Root

  const render = (item: ListConversationItemResource) => {
    act(() => root.render(<PostponeNotice conversation={item} />))
  }

  beforeEach(() => {
    mocks.postponeNotices = { chat: 1 }
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  test("shows the chosen duration and the 24-hour return time", () => {
    render(conversation(new Date(2026, 11, 25, 15, 59)))
    expect(container.textContent).toContain("successTitle 1")
    expect(container.textContent).toContain("successDescription 15:59")
  })

  test("says an unassigned chat will return to Unassigned", () => {
    render({
      ...conversation(new Date(2026, 11, 25, 15, 59)),
      assignedUserId: null,
    })
    expect(container.textContent).toContain(
      "unassignedSuccessDescription 15:59",
    )
  })

  test("renders nothing without a local notice", () => {
    mocks.postponeNotices = {}
    render(conversation(new Date(Date.now() + 60_000)))
    expect(container.textContent).toBe("")
  })

  test("renders nothing when the postpone is already due", () => {
    render(conversation(new Date(Date.now() - 60_000)))
    expect(container.textContent).toBe("")
  })
})
