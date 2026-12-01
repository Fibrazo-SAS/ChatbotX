import { beforeEach, describe, expect, test, vi } from "vitest"

type Input = {
  workspaceId: string
  contactId: string
  conversationId: string
  documentType?:
    | "nationalId"
    | "foreignId"
    | "taxId"
    | "passport"
    | "argentinaDni"
    | "argentinaCuit"
    | "argentinaCuil"
  documentId?: string
  gaiiaId?: string
}

type Schema = { parse: (value: unknown) => unknown }
type Endpoint = {
  input?: Schema
  output?: Schema
  middleware?: unknown
  mapper?: (input: Input) => string
  handler?: (args: { input: Input }) => Promise<unknown>
}

// Capture each chain separately, as in ads-api.test.ts. The call helper below
// also runs the registered input/output schemas, not just the raw handler.
const { authorizedAPI, mocks, workspaceAuthorizedMidddleware } = vi.hoisted(
  () => {
    const endpoints = new Map<string, Endpoint>()
    return {
      authorizedAPI: {
        route: vi.fn(({ path }: { path: string }) => {
          const endpoint: Endpoint = {}
          endpoints.set(path, endpoint)
          const chain = {
            input: vi.fn((schema: Schema) => {
              endpoint.input = schema
              return chain
            }),
            output: vi.fn((schema: Schema) => {
              endpoint.output = schema
              return chain
            }),
            use: vi.fn(
              (middleware: unknown, mapper: (input: Input) => string) => {
                endpoint.middleware = middleware
                endpoint.mapper = mapper
                return chain
              },
            ),
            handler: vi.fn((handler: Endpoint["handler"]) => {
              endpoint.handler = handler
              return { handler }
            }),
          }
          return chain
        }),
      },
      mocks: {
        endpoints,
        getContact: vi.fn(),
        findConversation: vi.fn(),
        requireScope: vi.fn(),
        reserve: vi.fn(),
        complete: vi.fn(),
        snapshot: vi.fn(),
        byDocument: vi.fn(),
        byGaiia: vi.fn(),
      },
      workspaceAuthorizedMidddleware: vi.fn(),
    }
  },
)

vi.mock("@/orpc", () => ({ authorizedAPI }))
vi.mock("@/middlewares/auth", () => ({ workspaceAuthorizedMidddleware }))
vi.mock("@/lib/auth/utils", () => ({
  getCurrentUserAndTargetWorkspace: vi.fn(),
}))
vi.mock("@chatbotx.io/database/client", () => ({ db: {} }))
vi.mock("@chatbotx.io/business", () => ({
  conversationService: { findBy: mocks.findConversation },
  sysbrazoClientLookupService: { getTicketSnapshot: mocks.snapshot },
  sysbrazoClientMultimediaService: {
    reserveIdentification: mocks.reserve,
    completeIdentification: mocks.complete,
  },
}))
vi.mock("@chatbotx.io/business/errors", () => ({
  ChatbotXException: class ChatbotXException extends Error {},
}))
vi.mock("@/features/contacts/permissions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/contacts/permissions")>()),
  requireContactPermissionScope: mocks.requireScope,
}))
vi.mock("@/features/contacts/queries/get-contact.query", () => ({
  getContact: mocks.getContact,
}))
vi.mock("@/features/contacts/queries/get-sysbrazo-client.query", () => ({
  getSysbrazoClientByDocumentId: mocks.byDocument,
  getSysbrazoClientByGaiiaId: mocks.byGaiia,
  getSysbrazoClientForConversation: vi.fn(),
  getSysbrazoClientOnu: vi.fn(),
}))
vi.mock("@/features/contacts/actions/add-contact-custom-field.action", () => ({
  setContactCustomFieldValue: vi.fn(),
}))
vi.mock("@/features/contacts/actions/add-contact-tag.action", () => ({
  addContactTags: vi.fn(),
}))
vi.mock("@/features/contacts/actions/create-contact.action", () => ({
  createContact: vi.fn(),
}))
vi.mock(
  "@/features/contacts/actions/delete-contact-custom-field.action",
  () => ({ deleteContactCustomFields: vi.fn() }),
)
vi.mock("@/features/contacts/actions/remove-contact-tag.action", () => ({
  removeContactTags: vi.fn(),
}))
vi.mock("@/features/contacts/queries/get-export-file.query", () => ({
  getExportFile: vi.fn(),
}))
vi.mock("@/features/contacts/queries/list-contact-fields.query", () => ({
  listContactCustomFields: vi.fn(),
}))
vi.mock("@/features/contacts/queries/list-contact-inboxes.queries", () => ({
  countContactInboxes: vi.fn(),
  listAudienceInboxesPreview: vi.fn(),
}))
vi.mock("@/features/contacts/queries/list-contact-tags.query", () => ({
  listContactTags: vi.fn(),
}))
vi.mock("@/features/contacts/queries/list-contacts.queries", () => ({
  countContacts: vi.fn(),
  listContacts: vi.fn(),
}))
vi.mock("@/features/contacts/queries/sysbrazo-support.query", () => ({
  createSysbrazoAutodiagnosticTicket: vi.fn(),
  createSysbrazoNote: vi.fn(),
  getSysbrazoAutodiagnosticDetail: vi.fn(),
  getSysbrazoAutodiagnostics: vi.fn(),
  getSysbrazoNotes: vi.fn(),
  getSysbrazoTickets: vi.fn(),
  resendSysbrazoContactValidation: vi.fn(),
  startSysbrazoAutodiagnostic: vi.fn(),
  updateSysbrazoNote: vi.fn(),
}))
// Unrelated contact schemas pull in much of the builder; the confirmation
// procedure still uses its real inline input and Sysbrazo output schemas.
vi.mock("@/features/workspaces/schema/resource", async () => {
  const { z } = await import("zod")
  return { withWorkspaceIdSchema: z.any() }
})
vi.mock("@/features/contacts/schema/action", async () => {
  const { z } = await import("zod")
  return {
    createContactRequest: z.any(),
    createContactResponse: z.any(),
    getExportFileRequest: z.any(),
    getExportFileResponse: z.any(),
  }
})
vi.mock("@/features/contacts/schema/contact-custom-field", async () => {
  const { z } = await import("zod")
  return {
    deleteContactCustomFieldRequest: z.any(),
    listContactCustomFieldsRequest: z.any(),
    listPublicContactCustomFieldsResponse: z.any(),
    setContactCustomFieldValueRequest: z.any(),
  }
})
vi.mock("@/features/contacts/schema/contact-tag", async () => {
  const { z } = await import("zod")
  return {
    addContactTagRequest: z.any(),
    listContactTagsRequest: z.any(),
    listContactTagsResponse: z.any(),
    removeContactTagRequest: z.any(),
  }
})
vi.mock("@/features/contacts/schema/query", async () => {
  const { z } = await import("zod")
  return {
    getContactRequest: z.any(),
    getContactResponse: z.any(),
    listContactInboxesAudiencePreviewRequest: z.any(),
    listContactInboxesAudiencePreviewResponse: z.any(),
    listContactsRequest: z.any(),
    listContactsResponse: z.any(),
  }
})

import { contactsAuthenticatedAPI } from "@/features/contacts/api/private"

const path =
  "/workspaces/{workspaceId}/contacts/{contactId}/sysbrazo-client/confirm"
const baseInput: Input = {
  workspaceId: "ws-1",
  contactId: "contact-1",
  conversationId: "conversation-1",
}
const documentInput: Input = {
  ...baseInput,
  documentType: "nationalId",
  documentId: "1.234.567",
}
const primary = {
  found: true,
  client: { id: 10, full_name: "Primary" },
  baseUrl: "https://sysbrazo.example",
}
const installation = {
  found: true,
  client: {
    id: 20,
    gaiia_id: 123,
    full_name: "Installation",
    email: "private@example.com",
    primary_phone: "5551234",
    alt_phone: "5559876",
    alt_phone_prefix: "+57",
  },
  baseUrl: "https://sysbrazo.example",
}
const identified = {
  found: true,
  lookup: installation,
  identityDocumentId: "1234567",
  primaryClientId: "10",
}
const snapshot = {
  hasOpenTicket: true,
  hasMassiveIncident: false,
  openTicketCount: 1,
  openTicketDisplayIds: ["T-20"],
  ticketStatusVerified: true,
  ticketStatusCheckedAt: new Date("2026-01-01"),
}

async function call(input: unknown) {
  const endpoint = mocks.endpoints.get(path)
  if (!(endpoint?.input && endpoint.output && endpoint.handler)) {
    throw new Error("Confirmation endpoint is not registered")
  }
  const parsed = endpoint.input.parse(input) as Input
  const result = await endpoint.handler({ input: parsed })
  return endpoint.output.parse(result)
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getContact.mockResolvedValue({ id: "contact-1" })
  mocks.findConversation.mockResolvedValue({ id: "conversation-1" })
  mocks.requireScope.mockResolvedValue({ canViewEmailAndPhone: true })
  mocks.reserve.mockResolvedValue("intent-1")
  mocks.complete.mockResolvedValue(undefined)
  mocks.snapshot.mockResolvedValue(snapshot)
  mocks.byDocument.mockResolvedValue(primary)
  mocks.byGaiia.mockResolvedValue(identified)
})

describe("confirmSysbrazoClientByDocumentAuthenticatedAPI", () => {
  test("registers the authenticated workspace endpoint", () => {
    expect(contactsAuthenticatedAPI).toHaveProperty(
      "confirmSysbrazoClientByDocumentAuthenticatedAPI",
    )
    const endpoint = mocks.endpoints.get(path)
    expect(endpoint?.middleware).toBe(workspaceAuthorizedMidddleware)
    expect(endpoint?.mapper?.(baseInput)).toBe("ws-1")
  })

  test("confirms Gaiia alone against the primary and snapshots the selected installation", async () => {
    expect(await call({ ...baseInput, gaiiaId: "123" })).toEqual(installation)
    expect(mocks.byGaiia).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      gaiiaId: "123",
      documentId: undefined,
    })
    expect(mocks.byDocument).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      documentId: "1234567",
    })
    expect(mocks.reserve).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conversation-1",
    })
    expect(mocks.reserve.mock.invocationCallOrder[0] as number).toBeGreaterThan(
      mocks.byGaiia.mock.invocationCallOrder[0] as number,
    )
    expect(mocks.reserve.mock.invocationCallOrder[0] as number).toBeLessThan(
      mocks.complete.mock.invocationCallOrder[0] as number,
    )
    expect(mocks.snapshot).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      documentId: "1234567",
      sysbrazoClientId: "20",
    })
    expect(mocks.complete).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conversation-1",
      intentVersion: "intent-1",
      documentId: "1234567",
      sysbrazoClientId: "20",
      ticketSnapshot: snapshot,
    })
  })

  test("confirms the normalized document alone and snapshots that client", async () => {
    expect(await call(documentInput)).toEqual(primary)
    expect(mocks.byGaiia).not.toHaveBeenCalled()
    expect(mocks.byDocument).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      documentId: "1234567",
    })
    expect(mocks.snapshot).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      documentId: "1234567",
      sysbrazoClientId: "10",
    })
    expect(mocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({
        documentId: "1234567",
        sysbrazoClientId: "10",
        intentVersion: "intent-1",
      }),
    )
  })

  test("normalizes hyphenated Argentina CUIT/CUIL before lookup", async () => {
    await expect(
      call({
        ...baseInput,
        documentType: "argentinaCuil",
        documentId: "20-12345678-3",
      }),
    ).resolves.toEqual(primary)
    expect(mocks.byDocument).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      documentId: "20123456783",
    })
  })

  test("accepts matching document and Gaiia after document normalization", async () => {
    expect(await call({ ...documentInput, gaiiaId: "123" })).toEqual(
      installation,
    )
    expect(mocks.byGaiia).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      gaiiaId: "123",
      documentId: "1234567",
    })
  })

  test("rejects a mismatched supplied document without exposing or completing an identity", async () => {
    await expect(
      call({ ...documentInput, documentId: "7654321", gaiiaId: "123" }),
    ).rejects.toThrow("identity could not be verified")
    expect(mocks.reserve).not.toHaveBeenCalled()
    expect(mocks.byDocument).not.toHaveBeenCalled()
    expect(mocks.snapshot).not.toHaveBeenCalled()
    expect(mocks.complete).not.toHaveBeenCalled()
  })

  test.each([
    {
      ...identified,
      lookup: {
        ...installation,
        client: { ...installation.client, gaiia_id: 999 },
      },
    },
    { ...identified, identityDocumentId: null },
    { ...identified, primaryClientId: null },
  ])("rejects incomplete or mismatched Gaiia identity", async (response) => {
    mocks.byGaiia.mockResolvedValue(response)
    await expect(call({ ...baseInput, gaiiaId: "123" })).rejects.toThrow(
      "identity could not be verified",
    )
    expect(mocks.snapshot).not.toHaveBeenCalled()
    expect(mocks.complete).not.toHaveBeenCalled()
  })

  test.each([
    { found: false },
    { ...primary, client: { id: 999 } },
  ])("rejects an absent or different document owner", async (response) => {
    mocks.byDocument.mockResolvedValue(response)
    await expect(call({ ...baseInput, gaiiaId: "123" })).rejects.toThrow(
      "identity could not be verified",
    )
    expect(mocks.snapshot).not.toHaveBeenCalled()
    expect(mocks.complete).not.toHaveBeenCalled()
  })

  test.each([
    "gaiia",
    "document",
  ])("keeps the current identity when the %s lookup misses", async (kind) => {
    const input =
      kind === "gaiia" ? { ...baseInput, gaiiaId: "123" } : documentInput
    const lookup = kind === "gaiia" ? mocks.byGaiia : mocks.byDocument
    lookup.mockResolvedValue({ found: false })
    expect(await call(input)).toEqual({ found: false })
    expect(lookup).toHaveBeenCalledOnce()
    expect(mocks.reserve).not.toHaveBeenCalled()
    expect(mocks.snapshot).not.toHaveBeenCalled()
    expect(mocks.complete).not.toHaveBeenCalled()
  })

  test("checks contact and conversation scope before reserving or looking up", async () => {
    mocks.findConversation.mockResolvedValue(null)
    await expect(call({ ...baseInput, gaiiaId: "123" })).rejects.toThrow(
      "Conversation not found",
    )
    expect(mocks.getContact).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      contactId: "contact-1",
    })
    expect(mocks.findConversation).toHaveBeenCalledWith({
      where: {
        id: "conversation-1",
        workspaceId: "ws-1",
        contactId: "contact-1",
      },
    })
    expect(mocks.reserve).not.toHaveBeenCalled()
    expect(mocks.byGaiia).not.toHaveBeenCalled()
  })

  test.each([
    "contact",
    "permission",
  ])("stops on denied %s access before reservation", async (denial) => {
    const guard = denial === "contact" ? mocks.getContact : mocks.requireScope
    guard.mockRejectedValue(new Error("access denied"))
    await expect(call({ ...baseInput, gaiiaId: "123" })).rejects.toThrow(
      "access denied",
    )
    expect(mocks.reserve).not.toHaveBeenCalled()
    expect(mocks.byGaiia).not.toHaveBeenCalled()
  })

  test("masks email and phones without permission while binding the selected client", async () => {
    mocks.requireScope.mockResolvedValue({ canViewEmailAndPhone: false })
    const result = await call({ ...baseInput, gaiiaId: "123" })
    expect(result).toEqual({
      ...installation,
      client: {
        ...installation.client,
        email: null,
        primary_phone: null,
        alt_phone: null,
        alt_phone_prefix: null,
        contact_validations: null,
      },
    })
    expect(mocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ sysbrazoClientId: "20" }),
    )
  })

  test("does not reuse a previous client's ticket snapshot when changing identity", async () => {
    const otherSnapshot = { ...snapshot, openTicketDisplayIds: ["T-30"] }
    mocks.snapshot
      .mockResolvedValueOnce(snapshot)
      .mockResolvedValueOnce(otherSnapshot)
    await call({ ...baseInput, gaiiaId: "123" })
    mocks.byGaiia.mockResolvedValue({
      ...identified,
      lookup: {
        ...installation,
        client: { ...installation.client, id: 30, gaiia_id: 456 },
      },
    })
    await call({ ...baseInput, gaiiaId: "456" })
    expect(mocks.snapshot).toHaveBeenNthCalledWith(2, {
      workspaceId: "ws-1",
      documentId: "1234567",
      sysbrazoClientId: "30",
    })
    expect(mocks.complete).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        sysbrazoClientId: "30",
        ticketSnapshot: otherSnapshot,
      }),
    )
  })

  test("uses an unverified empty snapshot if the selected client's ticket lookup fails", async () => {
    mocks.snapshot.mockRejectedValue(new Error("upstream unavailable"))
    expect(await call({ ...baseInput, gaiiaId: "123" })).toEqual(installation)
    expect(mocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({
        sysbrazoClientId: "20",
        ticketSnapshot: expect.objectContaining({
          hasOpenTicket: false,
          openTicketCount: 0,
          openTicketDisplayIds: [],
          ticketStatusVerified: false,
        }),
      }),
    )
  })

  test("does not return the lookup if completion rejects a stale reservation", async () => {
    mocks.complete.mockRejectedValue(new Error("identity changed"))
    await expect(call({ ...baseInput, gaiiaId: "123" })).rejects.toThrow(
      "identity changed",
    )
    expect(mocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({
        intentVersion: "intent-1",
        sysbrazoClientId: "20",
      }),
    )
  })

  test("rejects incomplete identifiers and invalid document input before reservation", async () => {
    for (const input of [
      baseInput,
      { ...baseInput, documentId: "1234567" },
      { ...baseInput, gaiiaId: "not-numeric" },
      { ...documentInput, documentId: "abc" },
    ]) {
      await expect(call(input)).rejects.toThrow()
    }
    expect(mocks.reserve).not.toHaveBeenCalled()
  })
})
