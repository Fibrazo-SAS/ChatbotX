import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import ConversationItem from "../src/features/conversations/conversation-item"
import type { ListConversationItemResource } from "../src/features/conversations/schema/resource"

const execute = vi.hoisted(() => vi.fn())
const focusConversationTickets = vi.hoisted(() => vi.fn())
const assigneeOptions = vi.hoisted(() => [
  { value: "u_4", label: "David Echeverry" },
  { value: "u_6", label: "Diana Ramirez" },
  { value: "t_5", label: "Soporte" },
])
vi.mock("next-intl", () => ({
  useLocale: () => "es",
  useTranslations: () => (key: string, values?: { count?: number }) =>
    key === "tickets" ? `Tickets ${values?.count}` : key,
}))
vi.mock("next-safe-action/hooks", () => ({ useAction: () => ({ execute }) }))
vi.mock("../src/features/chat/store/chat-store-provider", () => ({
  useChatStore: (select: (state: unknown) => unknown) =>
    select({
      activeConversationId: null,
      readConversation: vi.fn(),
      focusConversationTickets,
    }),
}))
vi.mock("../src/features/contacts/utils", () => ({ useAvatarUrl: () => "" }))
vi.mock("../src/features/users/provider/user-hook", () => ({
  useContactAssigneeOptions: () => assigneeOptions,
}))
vi.mock(
  "../src/features/conversations/actions/read-conversation.action",
  () => ({
    readConversationAction: vi.fn(),
  }),
)
vi.mock(
  "../src/features/conversations/queries/resolve-last-message-preview",
  () => ({
    resolveLastMessagePreview: () => "Último mensaje",
  }),
)
vi.mock("../src/features/conversations/utils/ad-badge", () => ({
  selectAdBadge: () => null,
  adBadgeLabelKey: () => "",
}))
vi.mock("@chatbotx.io/ui/components/ui/avatar", () => ({
  Avatar: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  AvatarFallback: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  AvatarImage: () => null,
}))
vi.mock("@chatbotx.io/ui/components/ui/badge", () => ({
  Badge: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}))
vi.mock("@chatbotx.io/ui/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
  }: {
    children: React.ReactNode
    onClick: () => void
  }) => (
    <button onClick={onClick} type="button">
      {children}
    </button>
  ),
}))
vi.mock("@chatbotx.io/ui/components/ui/tooltip", () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  TooltipTrigger: ({ render }: { render: React.ReactNode }) => render,
}))

let container: HTMLDivElement
let root: Root
const ticketStatusFixture = {
  ticketStatusVerified: true,
  hasOpenTicket: true,
  hasMassiveIncident: false,
  openTicketCount: 1,
  openTicketDisplayIds: ["64870"],
  ticketStatusCheckedAt: new Date("2026-01-02T00:00:00Z"),
}
const conversation = {
  id: "1",
  workspaceId: "2",
  contact: { fullName: "María Gómez" },
  contactInboxes: [{ id: "3", channel: "webchat" }],
  assignedUserId: "4",
  assignedUser: { id: "4", name: "David Echeverry" },
  assignedInboxTeamId: null,
  messageCount: 3,
  createdAt: new Date("2026-01-01"),
  lastActivityAt: new Date("2026-01-02"),
  agentLastReadAt: new Date("2026-01-03"),
  messages: [],
  sysbrazoTicketStatus: ticketStatusFixture,
} as unknown as ListConversationItemResource

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  focusConversationTickets.mockClear()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

test("shows ticket number, agent and the filled read indicator", async () => {
  await act(async () =>
    root.render(
      <ConversationItem conversation={conversation} onSelect={vi.fn()} />,
    ),
  )
  expect(container.textContent).toContain("bandOpenTicket #64870")
  expect(container.textContent).toContain("David E.")
  expect(container.querySelector(".lucide-globe")).not.toBeNull()
  expect(
    container.querySelector(".lucide-message-square")?.getAttribute("class"),
  ).toContain("fill-[#0ea5e9]")
})

test("updates the assignee label when assignment IDs change, even with stale relations", async () => {
  const render = async (item: ListConversationItemResource) => {
    await act(async () =>
      root.render(<ConversationItem conversation={item} onSelect={vi.fn()} />),
    )
  }
  await render(conversation)
  expect(container.textContent).toContain("David E.")

  await render({ ...conversation, assignedUserId: "6" })
  expect(container.textContent).toContain("Diana R.")
  expect(container.textContent).not.toContain("David E.")

  await render({
    ...conversation,
    assignedUserId: null,
    assignedInboxTeamId: "5",
  })
  expect(container.textContent).toContain("Soporte")
  expect(container.textContent).not.toContain("unassigned")

  await render({
    ...conversation,
    assignedUserId: null,
    assignedInboxTeamId: null,
  })
  expect(container.textContent).toContain("unassigned")
  expect(container.textContent).not.toContain("David E.")
})

test("does not display a stale agent name when the new agent is unavailable", async () => {
  await act(async () =>
    root.render(
      <ConversationItem
        conversation={{ ...conversation, assignedUserId: "missing" }}
        onSelect={vi.fn()}
      />,
    ),
  )
  expect(container.textContent).toContain("assignAdmin.user")
  expect(container.textContent).not.toContain("David E.")
  expect(container.textContent).not.toContain("unassigned")
})

test("links the ticket chip to that ticket in the tickets section", async () => {
  const onSelect = vi.fn()
  await act(async () =>
    root.render(
      <ConversationItem conversation={conversation} onSelect={onSelect} />,
    ),
  )

  const ticketLink = Array.from(container.querySelectorAll("a")).find((link) =>
    link.textContent?.includes("#64870"),
  )
  expect(ticketLink?.getAttribute("href")).toBe(
    "?conversationId=1#sysbrazo-ticket-64870",
  )

  await act(async () => ticketLink?.click())
  expect(onSelect).toHaveBeenCalledTimes(1)
  expect(focusConversationTickets).toHaveBeenCalledWith("1", "64870")
})

test("does not invent the number of a massive incident when multiple tickets exist", async () => {
  const multiple = {
    ...conversation,
    sysbrazoTicketStatus: {
      ...ticketStatusFixture,
      hasMassiveIncident: true,
      openTicketCount: 2,
      openTicketDisplayIds: ["100", "200"],
    },
  }
  await act(async () =>
    root.render(
      <ConversationItem conversation={multiple} onSelect={vi.fn()} />,
    ),
  )
  expect(container.textContent).toContain("bandMassive")
  expect(container.textContent).toContain("Tickets 2")
  expect(container.textContent).not.toContain("#100")

  const ticketLink = Array.from(container.querySelectorAll("a")).find((link) =>
    link.textContent?.includes("Tickets 2"),
  )
  expect(ticketLink?.getAttribute("href")).toBe(
    "?conversationId=1#sysbrazo-tickets",
  )
})
