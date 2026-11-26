// @vitest-environment jsdom

import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { ChatLayout } from "../src/features/chat/chat-layout"

const chat = vi.hoisted(() => ({
  conversations: [
    {
      id: "1",
      contact: { fullName: "Federico Rampi" },
      additionalAttributes: {},
    },
  ],
  activeConversationId: "1",
  postponeNotices: {},
  isFirstLoadConversation: false,
  isLoadingConversation: false,
  isBootstrappingUrlConversation: false,
  updateConversation: vi.fn(),
}))

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }))
vi.mock("next-safe-action/hooks", () => ({
  useAction: () => ({ execute: vi.fn(), isExecuting: false }),
}))
vi.mock("@/features/chat/store/chat-store-provider", () => ({
  useChatStore: (select: (state: typeof chat) => unknown) => select(chat),
}))
vi.mock("@/features/conversations/actions/disable-bot.action", () => ({
  disableBotAction: vi.fn(),
}))
vi.mock("@/features/conversations/utils/bot-state", () => ({
  BOT_DISABLE_DURATION_MS: 1000,
  isConversationActive: () => false,
}))
vi.mock("@/features/conversations/conversation-list", () => ({
  default: () => <div>Conversation list</div>,
}))
vi.mock("@/features/contacts/contact-inbox-panel", () => ({
  ContactInboxPanel: () => <div>Contact content</div>,
}))
vi.mock("@/features/messages/message-head", () => ({ default: () => null }))
vi.mock("@/features/messages/message-list", () => ({
  MessageList: () => <div data-testid="message-list">Chat messages</div>,
}))
vi.mock("@/features/messages/components/message-composer", () => ({
  MessageComposer: () => <div>Message composer</div>,
}))
vi.mock("@/features/saved-replies/quick-replies-panel", () => ({
  QuickRepliesPanel: () => null,
}))
vi.mock("@/features/chat/chat-realtime", () => ({ ChatRealtime: () => null }))

vi.mock("@chatbotx.io/ui/components/ui/resizable", () => ({
  ResizablePanelGroup: ({ children }: { children: ReactNode }) => (
    <div data-testid="panel-group">{children}</div>
  ),
  ResizableHandle: () => <div />,
  ResizablePanel: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
}))

describe("conversation panels", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
    act(() => root.render(<ChatLayout workspaceId="1" />))
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  test("collapses and restores the contact panel without hiding the inbox", () => {
    const collapse = container.querySelector<HTMLButtonElement>(
      '[aria-label="inboxPanels.collapseContact"]',
    )
    expect(collapse).not.toBeNull()
    expect(container.textContent).toContain("Conversation list")
    expect(container.textContent).toContain("Chat messages")
    expect(container.textContent).toContain("Message composer")
    const messageList = container.querySelector('[data-testid="message-list"]')
    const contactPanel = container.querySelector("aside")
    expect(contactPanel?.classList.contains("w-14")).toBe(false)

    act(() => collapse?.click())
    const expand = container.querySelector<HTMLButtonElement>(
      '[aria-label="inboxPanels.expandContact"]',
    )
    expect(expand).not.toBeNull()
    expect(container.textContent).toContain("FR")
    expect(container.textContent).toContain("inboxPanels.contactDetails")
    expect(container.textContent).toContain("Conversation list")
    expect(container.textContent).toContain("Chat messages")
    expect(container.textContent).toContain("Message composer")
    expect(contactPanel?.classList.contains("w-14")).toBe(true)
    expect(container.querySelector('[data-testid="message-list"]')).toBe(
      messageList,
    )
    expect(document.activeElement).toBe(expand)
    expect(container.querySelector("[hidden]")?.textContent).toContain(
      "Contact content",
    )

    act(() => expand?.click())
    expect(container.querySelector("[hidden]")).toBeNull()
    expect(
      container.querySelector('[aria-label="inboxPanels.collapseContact"]'),
    ).not.toBeNull()
    expect(container.textContent).toContain("Contact content")
    expect(container.textContent).toContain("Chat messages")
    expect(container.querySelector('[data-testid="message-list"]')).toBe(
      messageList,
    )
    expect(contactPanel?.classList.contains("w-14")).toBe(false)
  })

  test("keeps the contact sidebar outside the inbox and chat group", () => {
    const groups = container.querySelectorAll('[data-testid="panel-group"]')
    expect(groups).toHaveLength(1)
    expect(groups[0]?.textContent).toContain("Conversation list")
    expect(groups[0]?.textContent).toContain("Chat messages")
    expect(groups[0]?.textContent).not.toContain("Contact content")
    expect(container.querySelector("aside")?.textContent).toContain(
      "Contact content",
    )
  })
})
