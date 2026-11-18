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

  const fillIdentification = async ({
    type = "",
    document = "",
    gaiia = "",
  }: {
    type?: string
    document?: string
    gaiia?: string
  }) => {
    const select = container.querySelector("select")
    const inputs = container.querySelectorAll<HTMLInputElement>("input")
    if (!(select && inputs[0] && inputs[1])) {
      throw new Error("Identification form missing")
    }
    await act(async () => {
      select.value = type
      select.dispatchEvent(new Event("change", { bubbles: true }))
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set
      setter?.call(inputs[0], document)
      inputs[0].dispatchEvent(new Event("input", { bubbles: true }))
      setter?.call(inputs[1], gaiia)
      inputs[1].dispatchEvent(new Event("input", { bubbles: true }))
      await Promise.resolve()
    })
  }

  const submit = async () => {
    const form = container.querySelector("form")
    if (!form) {
      throw new Error("Identification form missing")
    }
    await act(async () =>
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      ),
    )
  }

  const submitDocument = async () => {
    await fillIdentification({ type: "nationalId", document: "1234567890" })
    await submit()
  }

  test("shows the identified client and hides the identification form", async () => {
    mocks.getClient.mockResolvedValue(active)
    await renderPanel()
    expect(container.textContent).not.toContain("identity.conversationContact")
    expect(container.textContent).not.toContain("Chat contact")
    expect(container.querySelector("header h1")?.textContent).toBe(
      "Example client",
    )
    expect(container.querySelector("form")).toBeNull()
    expect(container.textContent).toContain("Client services")
  })

  test("identifies the client after a confirmed lookup", async () => {
    mocks.confirmClient.mockResolvedValue(lookup)
    mocks.getClient
      .mockResolvedValueOnce({ contextStatus: "missing" })
      .mockResolvedValue(active)
    await renderPanel()
    expect(container.textContent).not.toContain("Chat contact")
    expect(container.textContent).toContain("identify.gaiiaId")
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

  test("identifies with Gaiia alone without sending document fields", async () => {
    mocks.confirmClient.mockResolvedValue(lookup)
    mocks.getClient
      .mockResolvedValueOnce({ contextStatus: "missing" })
      .mockResolvedValue(active)
    await renderPanel()
    await fillIdentification({ gaiia: "123" })
    await submit()
    expect(mocks.confirmClient).toHaveBeenCalledWith({
      workspaceId: "1",
      contactId: "2",
      conversationId: "3",
      gaiiaId: "123",
    })
    expect(container.textContent).toContain("Example client")
  })

  test("sends both identifiers when both are provided", async () => {
    mocks.confirmClient.mockResolvedValue({ found: false })
    await renderPanel()
    await fillIdentification({
      type: "nationalId",
      document: " 1234567890 ",
      gaiia: "123",
    })
    await submit()
    expect(mocks.confirmClient).toHaveBeenCalledWith({
      workspaceId: "1",
      contactId: "2",
      conversationId: "3",
      documentType: "nationalId",
      documentId: "1234567890",
      gaiiaId: "123",
    })
  })

  test.each([
    {},
    { type: "nationalId" },
    { document: "1234567890" },
    { type: "nationalId", gaiia: "123" },
    { document: "1234567890", gaiia: "123" },
    { type: "nationalId", document: "   ", gaiia: "123" },
  ])("rejects incomplete identification: %o", async (values) => {
    await renderPanel()
    await fillIdentification(values)
    await submit()
    expect(mocks.confirmClient).not.toHaveBeenCalled()
    const alert = container.querySelector('[role="alert"]')
    expect(alert?.textContent).toBe("identify.validationError")
    expect(container.querySelector("select")?.getAttribute("aria-describedby")).toBe(
      alert?.id,
    )
    expect(container.querySelector("select")?.getAttribute("aria-invalid")).toBe(
      "true",
    )
    await fillIdentification({ gaiia: "123" })
    expect(container.textContent).not.toContain("identify.validationError")
  })

  test("clears lookup errors and not-found results when Gaiia changes", async () => {
    mocks.confirmClient.mockRejectedValueOnce(new Error("lookup failed"))
    mocks.confirmClient.mockResolvedValueOnce({ found: false })
    await renderPanel()
    await fillIdentification({ gaiia: "123" })
    await submit()
    expect(container.textContent).toContain("identify.lookupError")
    await fillIdentification({ gaiia: "456" })
    expect(container.textContent).not.toContain("identify.lookupError")
    await submit()
    expect(container.textContent).toContain("identify.notFoundTitle")
    await fillIdentification({ gaiia: "789" })
    expect(container.textContent).not.toContain("identify.notFoundTitle")
  })
})
