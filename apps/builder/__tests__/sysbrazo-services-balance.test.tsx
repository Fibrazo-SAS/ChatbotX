import { NextIntlClientProvider } from "next-intl"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import esMessages from "../messages/es.json"
import {
  getSysbrazoClientByDocument,
  getSysbrazoClientByGaiiaId,
} from "../src/features/contacts/queries/get-sysbrazo-client.query"
import { sysbrazoClientSchema } from "../src/features/contacts/schema/sysbrazo-client"
import { ServicesBlock } from "../src/features/contacts/sysbrazo-panel/services-block"

const { executeMock } = vi.hoisted(() => ({ executeMock: vi.fn() }))

vi.mock("@chatbotx.io/business", () => ({
  externalRequestService: { execute: executeMock },
  botFieldService: { findByKey: vi.fn().mockResolvedValue(null) },
  flowVersionService: {
    listLatestPublishedByWorkspace: vi.fn().mockResolvedValue([
      {
        nodes: [
          {
            stepType: "callApi",
            url: "https://sysbrazo.example.com/api/botmaker/client/by-document?document_id={{document_id}}&botmaker=1",
            headers: [],
          },
        ],
      },
    ]),
  },
  sysbrazoClientMultimediaService: {},
}))

vi.mock("@/features/contacts/queries/list-contact-fields.query", () => ({
  listContactCustomFields: vi.fn().mockResolvedValue({
    data: [{ name: "document_id", value: "12345678" }],
  }),
}))

const balance = {
  statusName: "ACTIVE",
  daysSuspended: null,
  valueRemaining: 55,
  dateToExpire: "12-01-27 13:00:00",
  timeRemainingLabel: "55 días",
  timeRemainingDisplay: { value: 55, unit: "días" },
}

const activeClient = {
  id: "1",
  internet_status: "ACTIVE",
  internet_plan: "Internet Hogar",
  balance,
}

describe("Sysbrazo service balance", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 10, 18, 18))
    executeMock.mockReset()
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  const renderClient = async (client: unknown) => {
    const parsed = sysbrazoClientSchema.parse(client)
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="es" messages={esMessages}>
          <ServicesBlock client={parsed} />
        </NextIntlClientProvider>,
      )
      await Promise.resolve()
    })
  }

  test("preserves the account balance through document lookup and renders both service fields", async () => {
    executeMock.mockResolvedValueOnce({
      statusCode: 200,
      responseBody: JSON.stringify({ data: [activeClient] }),
    })

    const result = await getSysbrazoClientByDocument({
      workspaceId: "workspace-1",
      contactId: "contact-1",
    })

    expect(result.found).toBe(true)
    if (!result.found) {
      throw new Error("Expected the client document lookup to succeed")
    }
    expect(result.client.balance).toEqual(balance)
    await renderClient(result.client)

    expect(container.textContent).toContain("TIEMPO RESTANTE")
    expect(container.textContent).toContain("55 días")
    expect(container.textContent).toContain("FECHA DE CORTE")
    expect(container.textContent).toContain("2027/01/12 13:00")
    expect(container.textContent).not.toContain("Sin dato")
  })

  test("uses the selected installation balance through a Gaiia lookup", async () => {
    const installationBalance = {
      ...balance,
      valueRemaining: 7,
      dateToExpire: "25-11-26 13:00:00",
      timeRemainingLabel: "7 días",
      timeRemainingDisplay: { value: 7, unit: "días" },
    }
    executeMock.mockResolvedValueOnce({
      statusCode: 200,
      responseBody: JSON.stringify({
        data: [
          {
            ...activeClient,
            id: "2",
            gaiia_id: "installation-2",
            primary_client_id: "1",
            identity_document_id: "12345678",
            balance: installationBalance,
          },
        ],
      }),
    })

    const result = await getSysbrazoClientByGaiiaId({
      workspaceId: "workspace-1",
      gaiiaId: "installation-2",
    })

    expect(result.found).toBe(true)
    if (!result.found) {
      throw new Error("Expected the installation lookup to succeed")
    }
    expect(result.lookup.client.balance).toEqual(installationBalance)
    await renderClient(result.lookup.client)

    expect(container.textContent).toContain("7 días")
    expect(container.textContent).toContain("2026/11/25 13:00")
    expect(container.textContent).not.toContain("55 días")
  })

  test.each([
    { label: "14 horas", value: 14, unit: "horas" },
    { label: "35 minutos", value: 35, unit: "minutos" },
  ])("preserves the upstream remaining time in $unit", async (remaining) => {
    await renderClient({
      ...activeClient,
      balance: {
        ...balance,
        valueRemaining: 0,
        timeRemainingLabel: remaining.label,
        timeRemainingDisplay: { value: remaining.value, unit: remaining.unit },
      },
    })

    expect(container.textContent).toContain(remaining.label)
    expect(container.textContent).not.toContain("Sin dato")
  })

  test.each([
    undefined,
    null,
  ])("keeps missing balance visible as no data instead of inferring it from ACTIVE (%s)", async (missingBalance) => {
    await renderClient({ ...activeClient, balance: missingBalance })

    expect(container.textContent?.match(/Sin dato/g)).toHaveLength(2)
    expect(container.textContent).not.toContain("55 días")
    expect(container.textContent).not.toContain("2027/01/12")
  })

  test("does not fabricate a cutoff when Sysbrazo has no expiration data", async () => {
    await renderClient({
      ...activeClient,
      balance: {
        ...balance,
        valueRemaining: null,
        dateToExpire: null,
        timeRemainingLabel: "0 días",
        timeRemainingDisplay: { value: 0, unit: "días" },
      },
    })

    expect(container.textContent).toContain("0 días")
    expect(container.textContent?.match(/Sin dato/g)).toHaveLength(1)
    expect(container.textContent).not.toContain("2027/01/12")
  })

  test("preserves the suspension details when the balance has expired", async () => {
    await renderClient({
      ...activeClient,
      internet_status: "SUSPENDED",
      balance: {
        ...balance,
        statusName: "SUSPENDED",
        daysSuspended: 3,
        valueRemaining: null,
        dateToExpire: "15-11-26 13:00:00",
        timeRemainingLabel: "0 días",
        timeRemainingDisplay: { value: 0, unit: "días" },
      },
    })

    expect(container.textContent).toContain("2026/11/15 13:00")
    expect(container.textContent).toContain("Suspendido hace 3 d")
    expect(container.textContent).not.toContain("55 días")
  })
})
