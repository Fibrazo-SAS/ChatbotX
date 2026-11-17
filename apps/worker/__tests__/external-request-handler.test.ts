import { externalRequestStepDefaultFn } from "@chatbotx.io/flow-config"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const numericDocumentId = /^\d{5,20}$/

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  executeAndMap: vi.fn(),
  reserveIdentification: vi.fn(async () => "intent-1"),
  completeIdentification: vi.fn(async () => ({ id: "context-1" })),
  broadcast: vi.fn(async () => undefined),
  getTicketSnapshot: vi.fn(async () => ({
    hasOpenTicket: true,
    hasMassiveIncident: false,
    openTicketCount: 1,
    openTicketDisplayIds: ["#123"],
    ticketStatusVerified: true,
    ticketStatusCheckedAt: new Date("2026-11-12T00:00:00Z"),
  })),
  setValues: vi.fn(async () => undefined),
}))

vi.mock("@chatbotx.io/business", () => ({
  broadcastToWorkspaceParty: mocks.broadcast,
  externalRequestService: {
    execute: mocks.execute,
    executeAndMap: mocks.executeAndMap,
  },
  contactCustomFieldService: {
    setValues: mocks.setValues,
  },
  normalizeSysbrazoDocumentId: (value: string) =>
    numericDocumentId.test(value) ? value : null,
  sysbrazoClientMultimediaService: {
    reserveIdentification: mocks.reserveIdentification,
    completeIdentification: mocks.completeIdentification,
  },
  sysbrazoClientLookupService: {
    getTicketSnapshot: mocks.getTicketSnapshot,
  },
  // Faithful copy of the jsonBody cleaner (the real module cannot be
  // imported here: it pulls @chatbotx.io/integration-facebook-ads, which is
  // not resolvable in the test workspace). Keep in sync with
  // packages/business/src/external-request/service.ts.
  stripEmptyAndUnresolvedJsonValues: (jsonStr: string): string => {
    let parsed: unknown
    try {
      parsed = JSON.parse(jsonStr)
    } catch {
      return jsonStr
    }

    const clean = (value: unknown): unknown => {
      if (Array.isArray(value)) {
        return value.map(clean)
      }
      if (value && typeof value === "object") {
        const out: Record<string, unknown> = {}
        for (const [key, entry] of Object.entries(value)) {
          if (
            typeof entry === "string" &&
            (entry.length === 0 || entry.includes("{{"))
          ) {
            continue
          }
          out[key] = clean(entry)
        }
        return out
      }
      return value
    }

    return JSON.stringify(clean(parsed))
  },
}))

vi.mock("@chatbotx.io/variables", () => ({
  resolveContactVariablesDeep: vi.fn(
    async (_contactId: string, value: unknown, _source: unknown) => value,
  ),
  extractVariables: vi.fn((text: string) => {
    const matches = [...text.matchAll(/\{\{([\w.]+)\}\}/g)]
    return [...new Set(matches.map((match) => match[1]))]
  }),
  interpolate: vi.fn((text: string, mapping: Record<string, string>) =>
    text.replace(
      /\{\{([\w.]+)\}\}/g,
      (match, variable) => mapping[variable] ?? match,
    ),
  ),
  getSystemFieldValue: vi.fn(async () => null),
  contactVariableService: {
    getAll: vi.fn(async () => ({
      contact: {},
      contactInbox: {},
      customFieldsMap: new Map([
        [
          "name",
          { key: "name", type: "text", value: 'O"Brien', description: "" },
        ],
      ]),
      workspace: {},
    })),
  },
}))

vi.mock("@chatbotx.io/database/client", () => ({
  db: {},
}))

vi.mock("@chatbotx.io/events", () => ({
  emitCustomFieldChanged: vi.fn(),
}))

const { externalRequest } = await import(
  "../src/integration/handlers/tool-handler"
)
const { contactVariableService, resolveContactVariablesDeep } = await import(
  "@chatbotx.io/variables"
)

const createProps = () =>
  ({
    conversation: {
      id: "conversation-1",
      workspaceId: "workspace-1",
      contactId: "contact-1",
    },
    contactInbox: {
      id: "contact-inbox-1",
      contactId: "contact-1",
      inboxId: "inbox-1",
    },
    step: {
      ...externalRequestStepDefaultFn(),
      id: "step-1",
      url: "https://api.example.com/data",
      mapping: [{ jsonPath: "id", outputFieldId: "field-1" }],
    },
  }) as Parameters<typeof externalRequest>[0]

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("externalRequest step handler", () => {
  test("returns success and calls executeAndMap with resolved step", async () => {
    mocks.executeAndMap.mockResolvedValue({
      statusCode: 200,
      durationMs: 10,
      responseBody: '{"id":"abc"}',
      responseHeaders: {},
    })

    const result = await externalRequest(createProps())

    expect(result).toEqual({ status: "success", result: null })
    expect(mocks.executeAndMap).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "workspace-1",
        contactId: "contact-1",
        mapping: [{ jsonPath: "id", outputFieldId: "field-1" }],
      }),
    )
    expect(resolveContactVariablesDeep).toHaveBeenCalledWith(
      "contact-1",
      expect.anything(),
      expect.objectContaining({
        contactInbox: expect.objectContaining({ id: "contact-inbox-1" }),
      }),
    )
  })

  test("maps a non-2xx status to an error result", async () => {
    mocks.executeAndMap.mockResolvedValue({
      statusCode: 500,
      durationMs: 10,
      responseBody: "",
      responseHeaders: {},
    })

    const result = await externalRequest(createProps())

    expect(result).toMatchObject({ status: "error" })
    expect(result.errorMessage).toContain("500")
  })

  test("activates the conversation context after a successful Sysbrazo lookup", async () => {
    mocks.executeAndMap.mockResolvedValue({
      statusCode: 200,
      durationMs: 10,
      responseBody: '{"data":[{"id":456}]}',
      responseHeaders: {},
    })

    const props = createProps()
    props.step = {
      ...props.step,
      url: "https://sysbrazo.example/api/botmaker/client/by-document?document_id=1045123456&botmaker=1",
    }

    await externalRequest(props)

    expect(mocks.reserveIdentification).toHaveBeenCalledWith({
      workspaceId: "workspace-1",
      conversationId: "conversation-1",
    })
    expect(
      mocks.reserveIdentification.mock.invocationCallOrder[0],
    ).toBeLessThan(mocks.executeAndMap.mock.invocationCallOrder[0])
    expect(mocks.completeIdentification).toHaveBeenCalledWith({
      workspaceId: "workspace-1",
      conversationId: "conversation-1",
      intentVersion: "intent-1",
      documentId: "1045123456",
      sysbrazoClientId: "456",
      ticketSnapshot: {
        hasOpenTicket: true,
        hasMassiveIncident: false,
        openTicketCount: 1,
        openTicketDisplayIds: ["#123"],
        ticketStatusVerified: true,
        ticketStatusCheckedAt: new Date("2026-11-12T00:00:00Z"),
      },
    })
  })

  test("does not activate context when Sysbrazo returns no client", async () => {
    mocks.executeAndMap.mockResolvedValue({
      statusCode: 200,
      durationMs: 10,
      responseBody: '{"data":[]}',
      responseHeaders: {},
    })

    const props = createProps()
    props.step = {
      ...props.step,
      url: "https://sysbrazo.example/api/botmaker/client/by-document?document_id=1045123456",
    }

    await externalRequest(props)

    expect(mocks.reserveIdentification).toHaveBeenCalledOnce()
    expect(mocks.completeIdentification).not.toHaveBeenCalled()
  })

  test.each([
    "https://sysbrazo.example/api/botmaker/client/by-document/other?document_id=1045123456",
    "https://sysbrazo.example/api/botmaker/client/by-document",
    "https://api.example.com/data",
  ])("does not reserve for an ineligible URL %s", async (url) => {
    mocks.executeAndMap.mockResolvedValue({
      statusCode: 200,
      responseBody: "{}",
    })
    const props = createProps()
    props.step = { ...props.step, url }
    await externalRequest(props)
    expect(mocks.reserveIdentification).not.toHaveBeenCalled()
  })

  test("reserves without completing when the lookup document is invalid", async () => {
    mocks.executeAndMap.mockResolvedValue({
      statusCode: 200,
      responseBody: '{"data":[{"id":456}]}',
    })
    const props = createProps()
    props.step = {
      ...props.step,
      url: "https://sysbrazo.example/api/botmaker/client/by-document?document_id=!!!",
    }
    await externalRequest(props)
    expect(mocks.reserveIdentification).toHaveBeenCalledOnce()
    expect(mocks.completeIdentification).not.toHaveBeenCalled()
  })

  test.each([
    302, 404, 500,
  ])("does not complete a lookup with status %i", async (statusCode) => {
    mocks.executeAndMap.mockResolvedValue({
      statusCode,
      responseBody: '{"data":[{"id":456}]}',
    })
    const props = createProps()
    props.step = {
      ...props.step,
      url: "https://sysbrazo.example/api/botmaker/client/by-document?document_id=1045123456",
    }
    await externalRequest(props)
    expect(mocks.reserveIdentification).toHaveBeenCalledOnce()
    expect(mocks.completeIdentification).not.toHaveBeenCalled()
  })

  test("signals a reservation without sending document data", async () => {
    mocks.executeAndMap.mockRejectedValue(new Error("network failure"))
    const props = createProps()
    props.step = {
      ...props.step,
      url: "https://sysbrazo.example/api/botmaker/client/by-document?document_id=1045123456",
    }
    await externalRequest(props)
    expect(mocks.completeIdentification).not.toHaveBeenCalled()
    expect(mocks.broadcast).toHaveBeenCalledWith("workspace-1", {
      eventType: "contactCustomFieldChanged",
      data: { contactId: "contact-1", changes: [] },
    })
  })

  test("returns an error result when the request throws", async () => {
    mocks.executeAndMap.mockRejectedValue(new Error("network failure"))

    const result = await externalRequest(createProps())

    expect(result).toEqual({
      status: "error",
      errorMessage: "network failure",
      result: null,
    })
  })

  test("JSON-escapes a contact variable substituted into jsonBody", async () => {
    mocks.executeAndMap.mockResolvedValue({
      statusCode: 200,
      durationMs: 10,
      responseBody: "{}",
      responseHeaders: {},
    })

    const props = createProps()
    props.step = {
      ...props.step,
      method: "POST",
      body: { bodyType: "json", jsonBody: '{"name":"{{name}}"}' },
    }

    await externalRequest(props)

    const call = mocks.executeAndMap.mock.calls[0]?.[0]
    expect(call.input.body).toEqual({
      bodyType: "json",
      jsonBody: '{"name":"O\\"Brien"}',
    })
    expect(() => JSON.parse(call.input.body.jsonBody)).not.toThrow()
    expect(contactVariableService.getAll).toHaveBeenCalledWith({
      contactId: "contact-1",
      contactInbox: expect.objectContaining({ id: "contact-inbox-1" }),
      // Conversation context is what lets {{me}} scope its privacy link.
      conversation: expect.objectContaining({ id: "conversation-1" }),
    })
  })
})
