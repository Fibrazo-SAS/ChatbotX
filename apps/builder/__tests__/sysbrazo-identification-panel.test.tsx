import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { SysbrazoPanel } from "../src/features/contacts/sysbrazo-panel/sysbrazo-panel"

const mocks = vi.hoisted(() => ({
  getClient: vi.fn(),
  confirmClient: vi.fn(),
  getOnu: vi.fn(),
}))

vi.mock("next-intl", () => ({
  useLocale: () => "es",
  useTranslations: () => (key: string, values?: { id?: string }) =>
    values?.id ? `${key}: ${values.id}` : key,
}))
vi.mock("@/lib/orpc/orpc", () => ({
  client: {
    contactsAPIs: {
      getSysbrazoClientAuthenticatedAPI: mocks.getClient,
      lookupSysbrazoClientByDocumentAuthenticatedAPI: mocks.confirmClient,
      confirmSysbrazoClientByDocumentAuthenticatedAPI: mocks.confirmClient,
      getSysbrazoOnuAuthenticatedAPI: mocks.getOnu,
    },
  },
}))
vi.mock("../src/features/contacts/sysbrazo-panel/contact-block", () => ({
  ContactBlock: () => <div>Client contact</div>,
}))
vi.mock("../src/features/contacts/sysbrazo-panel/services-block", () => ({
  ServicesBlock: () => <div>Client services</div>,
}))
vi.mock("../src/features/contacts/sysbrazo-panel/onu-block", () => ({
  OnuBlock: () => null,
}))
vi.mock("../src/features/contacts/sysbrazo-panel/autodiagnostic-block", () => ({
  AutodiagnosticBlock: () => null,
}))
vi.mock("../src/features/contacts/sysbrazo-panel/tickets-block", () => ({
  TicketsBlock: () => null,
}))
vi.mock("../src/features/contacts/sysbrazo-panel/notes-block", () => ({
  NotesBlock: () => null,
}))
vi.mock("../src/features/contacts/sysbrazo-panel/multimedia-block", () => ({
  MultimediaBlock: () => null,
}))

const lookup = {
  found: true as const,
  client: { id: 42, gaiia_id: "123", full_name: "Example client" },
}
const active = {
  contextStatus: "active",
  expiresAt: new Date(Date.now() + 60_000),
  identityVersion: "0bf55f10-9506-4da6-9abe-364369f1f8e8",
  lookup,
}

describe("Sysbrazo identification panel", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.resetAllMocks()
    mocks.getClient.mockResolvedValue({ contextStatus: "missing" })
    mocks.getOnu.mockResolvedValue(null)
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  const renderPanel = async () => {
    await act(async () => {
      root.render(
        <SysbrazoPanel
          contactId="2"
          contactName="Chat contact"
          conversationId="3"
          workspaceId="1"
        />,
      )
      await Promise.resolve()
    })
  }

  const submitDocument = async () => {
    const select = container.querySelector("select")
    const input = container.querySelector<HTMLInputElement>("input")
    const form = container.querySelector("form")
    if (!(select && input && form)) {
      throw new Error("Identification form missing")
    }
    await act(async () => {
      select.value = "nationalId"
      select.dispatchEvent(new Event("change", { bubbles: true }))
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set
      setter?.call(input, "1234567890")
      input.dispatchEvent(new Event("input", { bubbles: true }))
      await Promise.resolve()
    })
    await act(async () =>
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      ),
    )
  }

  test("shows the identified client and hides the identification form", async () => {
    mocks.getClient.mockResolvedValue(active)
    await renderPanel()
    expect(container.textContent).toContain("identity.conversationContact")
    expect(container.textContent).toContain("Chat contact")
    expect(container.textContent).toContain("identity.sysbrazoClient")
    expect(container.textContent).toContain("Example client")
    expect(container.textContent).toContain("identity.gaiiaId: 123")
    expect(container.querySelector("form")).toBeNull()
    expect(container.textContent).toContain("Client services")
  })

  test("identifies the client after a confirmed lookup", async () => {
    mocks.confirmClient.mockResolvedValue(lookup)
    mocks.getClient
      .mockResolvedValueOnce({ contextStatus: "missing" })
      .mockResolvedValue(active)
    await renderPanel()
    expect(container.textContent).toContain("Chat contact")
    expect(container.textContent).toContain("identify.gaiiaIdOptional")
    await submitDocument()
    expect(mocks.confirmClient).toHaveBeenCalledWith({
      workspaceId: "1",
      contactId: "2",
      conversationId: "3",
      documentType: "nationalId",
      documentId: "1234567890",
    })
    expect(container.textContent).toContain("Example client")
    expect(container.querySelector("form")).toBeNull()
  })

  test("keeps the form and displays the not-found state", async () => {
    mocks.confirmClient.mockResolvedValue({ found: false })
    await renderPanel()
    await submitDocument()
    expect(container.textContent).toContain("identify.notFoundTitle")
    expect(container.querySelector("form")).not.toBeNull()
    expect(container.textContent).not.toContain("Client services")
  })
})
