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
  useTranslations:
    () => (key: string, values?: { id?: string; name?: string }) => {
      if (values?.id) {
        return `${key}: ${values.id}`
      }
      if (values?.name) {
        return `${key}: ${values.name}`
      }
      return key
    },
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
  AutodiagnosticBlock: ({ hasCpe }: { hasCpe: boolean }) => (
    <div data-has-cpe={String(hasCpe)} data-testid="autodiagnostic-block" />
  ),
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
  client: {
    id: 42,
    gaiia_id: "123",
    full_name: "Example client",
    has_cpe: true,
  },
}
const active = {
  contextStatus: "active",
  expiresAt: new Date(Date.now() + 60_000),
  identityVersion: "0bf55f10-9506-4da6-9abe-364369f1f8e8",
  lookup,
}
const otherLookup = {
  found: true as const,
  client: { id: 77, gaiia_id: "999", full_name: "Other client" },
}
const otherActive = {
  contextStatus: "active",
  expiresAt: new Date(Date.now() + 60_000),
  identityVersion: "a2ad55f8-0e52-4b9c-b3d1-7a6f2d8d1c34",
  lookup: otherLookup,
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

  const renderPanel = async (countryCode?: string) => {
    await act(async () => {
      root.render(
        <SysbrazoPanel
          contactId="2"
          contactName="Chat contact"
          conversationId="3"
          countryCode={countryCode}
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
    const select = container.querySelectorAll("select")[1]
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

  const changeDocumentCountry = async (country: "auto" | "AR" | "CO") => {
    const select = container.querySelectorAll("select")[0]
    if (!select) {
      throw new Error("Document country selector missing")
    }
    await act(async () => {
      select.value = country
      select.dispatchEvent(new Event("change", { bubbles: true }))
      await Promise.resolve()
    })
  }

  const submitDocument = async () => {
    await fillIdentification({ type: "nationalId", document: "1234567890" })
    await submit()
  }

  const toggleOtherClient = async () => {
    const trigger = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("identify.other.title"),
    )
    if (!trigger) {
      throw new Error("Other-client trigger missing")
    }
    await act(async () => {
      trigger.click()
      await Promise.resolve()
    })
  }

  test("shows the identified client with the other-client section collapsed", async () => {
    mocks.getClient.mockResolvedValue(active)
    await renderPanel()
    expect(container.textContent).not.toContain("identity.conversationContact")
    expect(container.textContent).not.toContain("Chat contact")
    expect(container.querySelector("header h1")?.textContent).toBe(
      "Example client",
    )
    expect(container.textContent).toContain("identify.other.title")
    expect(container.textContent).not.toContain("identify.other.description")
    expect(container.querySelector("form")).toBeNull()
    expect(container.textContent).toContain("identity.gaiiaId: 123")
    expect(container.textContent).toContain("Client services")
    expect(mocks.getOnu).toHaveBeenCalledTimes(1)
    expect(
      container
        .querySelector('[data-testid="autodiagnostic-block"]')
        ?.getAttribute("data-has-cpe"),
    ).toBe("true")
  })

  test("skips the ONU request and disables autodiagnostics when no CPE is assigned", async () => {
    mocks.getClient.mockResolvedValue({
      ...active,
      lookup: {
        ...lookup,
        client: { ...lookup.client, has_cpe: false },
      },
    })

    await renderPanel()

    expect(mocks.getOnu).not.toHaveBeenCalled()
    expect(
      container
        .querySelector('[data-testid="autodiagnostic-block"]')
        ?.getAttribute("data-has-cpe"),
    ).toBe("false")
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

  test("marks the document number field when the document is not found", async () => {
    mocks.confirmClient.mockResolvedValue({ found: false })
    await renderPanel()
    await submitDocument()
    expect(container.textContent).toContain("identify.notFoundDocument")
    expect(container.textContent).not.toContain("identify.notFoundCurrent")
    expect(container.querySelector("form")).not.toBeNull()
    expect(container.textContent).not.toContain("Client services")
    const documentInput = container.querySelectorAll("input")[0]
    const gaiiaInput = container.querySelectorAll("input")[1]
    expect(documentInput?.getAttribute("aria-invalid")).toBe("true")
    expect(documentInput?.className).toContain("border-destructive")
    expect(gaiiaInput?.getAttribute("aria-invalid")).toBe("false")
    expect(
      container.querySelectorAll("select")[1]?.getAttribute("aria-invalid"),
    ).toBe("false")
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

  test("shows Argentina document types and keeps the Gaiia ID lookup available", async () => {
    mocks.confirmClient.mockResolvedValue({ found: false })
    await renderPanel("AR")

    const countrySelect = container.querySelectorAll("select")[0]
    const documentTypeSelect = container.querySelectorAll("select")[1]
    expect(countrySelect?.value).toBe("auto")
    expect(
      Array.from(documentTypeSelect?.options ?? []).map(
        (option) => option.value,
      ),
    ).toEqual([
      "",
      "argentinaDni",
      "argentinaCuit",
      "argentinaCuil",
      "passport",
    ])
    expect(container.textContent).toContain(
      "identify.documentTypes.argentinaDni",
    )
    expect(container.textContent).not.toContain(
      "identify.documentTypes.nationalId",
    )
    await fillIdentification({
      type: "argentinaCuil",
      document: "20-12345678-3",
    })
    await changeDocumentCountry("CO")
    expect(
      Array.from(container.querySelectorAll("select")[1]?.options ?? []).map(
        (option) => option.value,
      ),
    ).toEqual(["", "nationalId", "foreignId", "taxId", "passport"])
    expect(container.querySelectorAll("select")[1]?.value).toBe("")
    expect(
      container.querySelectorAll<HTMLInputElement>("input")[0]?.value,
    ).toBe("20-12345678-3")
    await changeDocumentCountry("AR")
    expect(container.querySelector("input")?.getAttribute("placeholder")).toBe(
      "identify.documentNumberPlaceholderArgentina",
    )
    expect(container.querySelectorAll("input")[1]?.inputMode).toBe("numeric")

    await fillIdentification({ gaiia: "123" })
    await submit()
    expect(mocks.confirmClient).toHaveBeenCalledWith({
      workspaceId: "1",
      contactId: "2",
      conversationId: "3",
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
    expect(
      container.querySelectorAll("select")[1]?.getAttribute("aria-describedby"),
    ).toBe(alert?.id)
    expect(
      container.querySelectorAll("select")[1]?.getAttribute("aria-invalid"),
    ).toBe("true")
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
    expect(container.textContent).toContain("identify.notFoundDescription")
    expect(
      container.querySelectorAll("input")[1]?.getAttribute("aria-invalid"),
    ).toBe("true")
    await fillIdentification({ gaiia: "789" })
    expect(container.textContent).not.toContain("identify.notFoundDescription")
  })

  test("expands the other-client form and keeps the current client on a miss", async () => {
    mocks.getClient.mockResolvedValue(active)
    mocks.confirmClient.mockResolvedValue({ found: false })
    await renderPanel()
    await toggleOtherClient()
    expect(container.textContent).toContain("identify.other.description")
    expect(container.querySelector("form")).not.toBeNull()
    await submitDocument()
    expect(mocks.confirmClient).toHaveBeenCalledWith({
      workspaceId: "1",
      contactId: "2",
      conversationId: "3",
      documentType: "nationalId",
      documentId: "1234567890",
    })
    expect(container.textContent).toContain("identify.notFoundDocument")
    expect(container.textContent).toContain(
      "identify.notFoundCurrent: Example client",
    )
    expect(container.querySelector("header h1")?.textContent).toBe(
      "Example client",
    )
    expect(container.textContent).toContain("Client services")
    expect(container.querySelector("form")).not.toBeNull()
  })

  test("replaces the current client after a confirmed other-client lookup", async () => {
    mocks.getClient.mockResolvedValueOnce(active).mockResolvedValue(otherActive)
    mocks.confirmClient.mockResolvedValue(otherLookup)
    await renderPanel()
    await toggleOtherClient()
    await submitDocument()
    expect(container.querySelector("header h1")?.textContent).toBe(
      "Other client",
    )
    expect(container.textContent).toContain("identity.gaiiaId: 999")
    expect(container.querySelector("form")).toBeNull()
    expect(container.textContent).toContain("Client services")
  })
})
