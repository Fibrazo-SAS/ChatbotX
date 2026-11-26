import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { ConversationFilter } from "../src/features/conversations/conversation-filter"

const state = vi.hoisted(() => ({ setValue: vi.fn() }))
vi.mock("next-intl", () => ({
  useLocale: () => "es",
  useTranslations: () => (key: string) => key,
}))
vi.mock("react-hook-form", () => ({
  useFormContext: () => ({ control: {}, setValue: state.setValue }),
  useWatch: () => undefined,
}))
vi.mock("../src/features/chat/store/chat-store-provider", () => ({
  useChatStore: (select: (store: unknown) => unknown) =>
    select({
      filters: {},
      conversationSummary: {
        direct: {
          unread: 4,
          mine: 8,
          unassigned: 6,
          postponed: 7,
          openSysbrazoTicket: 5,
          massiveSysbrazoIncident: 3,
        },
        channels: [],
        assigneeUsers: [],
        assigneeInboxTeams: [],
      },
    }),
}))
vi.mock("../src/features/inboxes/provider/inbox-hook", () => ({
  useConfiguredInboxTypeOptions: () => [],
  useWhatsappInboxOptions: () => [
    { label: "Línea 300 111 2222", value: "10" },
    { label: "Línea 300 333 4444", value: "11" },
  ],
}))
vi.mock("../src/features/users/provider/user-hook", () => ({
  useContactAssigneeOptions: () => [],
}))
vi.mock("../src/features/contact-filter", () => ({
  ContactFilterDialog: () => null,
}))
vi.mock("@chatbotx.io/ui/components/ui/calendar", () => ({
  Calendar: () => null,
}))
vi.mock("@chatbotx.io/ui/components/ui/input", () => ({ Input: () => null }))
vi.mock("@chatbotx.io/ui/components/ui/popover", () => ({
  Popover: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PopoverContent: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  PopoverTrigger: ({ render }: { render: React.ReactNode }) => render,
}))
vi.mock("@chatbotx.io/ui/components/ui/button", () => ({
  Button: ({ children, onClick, ...props }: React.ComponentProps<"button">) => (
    <button {...props} onClick={onClick} type="button">
      {children}
    </button>
  ),
}))

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  state.setValue.mockClear()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

test("shows known-issue filters directly with descriptions and counts", async () => {
  await act(async () => root.render(<ConversationFilter />))
  expect(container.textContent).toContain("knownIssue")
  expect(container.textContent).toContain("openTicketDescription")
  expect(container.textContent).toContain("massiveIncidentDescription")
  const buttons = Array.from(container.querySelectorAll("button"))
  const openTicket = buttons.find((button) =>
    button.textContent?.includes("openTicketDescription"),
  )
  const massive = buttons.find((button) =>
    button.textContent?.includes("massiveIncidentDescription"),
  )
  expect(openTicket?.textContent).toContain("5")
  expect(massive?.textContent).toContain("3")
  await act(async () => openTicket?.click())
  expect(state.setValue).toHaveBeenCalledWith("hasOpenSysbrazoTicket", true)
})

test("toggles the postponed filter with its count", async () => {
  await act(async () => root.render(<ConversationFilter />))

  const postponed = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent?.includes("postponed"),
  )
  expect(postponed?.textContent).toContain("7")
  await act(async () => postponed?.click())
  expect(state.setValue).toHaveBeenCalledWith("postponedOnly", true)
})

test("filters by the selected WhatsApp line", async () => {
  await act(async () => root.render(<ConversationFilter />))

  const byWhatsapp = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent?.trim() === "byWhatsappNumber",
  )
  expect(byWhatsapp).not.toBeUndefined()
  await act(async () => byWhatsapp?.click())

  const line = Array.from(container.querySelectorAll("button")).find((button) =>
    button.textContent?.includes("Línea 300 111 2222"),
  )
  expect(line).not.toBeUndefined()
  await act(async () => line?.click())

  expect(state.setValue).toHaveBeenCalledWith("whatsappInboxId", "10")
})
