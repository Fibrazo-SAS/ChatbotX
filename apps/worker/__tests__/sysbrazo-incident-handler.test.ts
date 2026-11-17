import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  listActiveContexts: vi.fn(),
  applyTicketSnapshot: vi.fn(),
  invalidateTicketSnapshot: vi.fn(),
  getTicketSnapshot: vi.fn(),
  broadcast: vi.fn().mockResolvedValue(undefined),
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}))

vi.mock("@chatbotx.io/business", () => ({
  broadcastToWorkspaceParty: mocks.broadcast,
  sysbrazoClientLookupService: { getTicketSnapshot: mocks.getTicketSnapshot },
  sysbrazoClientMultimediaService: {
    listActiveContextsByClientIds: mocks.listActiveContexts,
    applyTicketSnapshot: mocks.applyTicketSnapshot,
    invalidateTicketSnapshot: mocks.invalidateTicketSnapshot,
  },
}))
vi.mock("@chatbotx.io/partysocket-config", () => ({
  RealtimeEventType: {
    sysbrazoTicketStatusChanged: "sysbrazoTicketStatusChanged",
  },
}))
vi.mock("../src/lib/logger", () => ({ logger: mocks.logger }))

const { refreshSysbrazoIncident } = await import(
  "../src/integration/handlers/sysbrazo-incident"
)

const context = {
  id: "ctx-1",
  workspaceId: "ws-1",
  conversationId: "conv-1",
  contactId: "contact-1",
  sysbrazoClientId: "42",
  documentId: "1045",
  identityVersion: "ver-1",
}

const snapshot = {
  hasOpenTicket: true,
  hasMassiveIncident: true,
  openTicketCount: 1,
  openTicketDisplayIds: ["T-1"],
  ticketStatusVerified: true,
  ticketStatusCheckedAt: new Date(),
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.listActiveContexts.mockResolvedValue([context])
  mocks.getTicketSnapshot.mockResolvedValue(snapshot)
  mocks.applyTicketSnapshot.mockResolvedValue(true)
  mocks.invalidateTicketSnapshot.mockResolvedValue(true)
  mocks.broadcast.mockResolvedValue(undefined)
})

describe("refreshSysbrazoIncident", () => {
  test("writes the refreshed snapshot for the active context and signals the workspace", async () => {
    await refreshSysbrazoIncident({
      affected: true,
      source: "odoo",
      sysbrazoClientIds: ["42", "42"],
    })

    expect(mocks.listActiveContexts).toHaveBeenCalledOnce()
    expect(mocks.getTicketSnapshot).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      documentId: "1045",
      sysbrazoClientId: "42",
    })
    expect(mocks.applyTicketSnapshot).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      identityVersion: "ver-1",
      snapshot,
    })
    expect(mocks.broadcast).toHaveBeenCalledWith("ws-1", {
      eventType: "sysbrazoTicketStatusChanged",
      data: {
        contactIds: ["contact-1"],
        conversationIds: ["conv-1"],
      },
    })
  })

  test("does not signal a conversation whose identity was replaced", async () => {
    mocks.applyTicketSnapshot.mockResolvedValue(false)

    await refreshSysbrazoIncident({
      affected: false,
      source: "krill",
      sysbrazoClientIds: ["42"],
    })

    expect(mocks.broadcast).not.toHaveBeenCalled()
  })

  test("marks the snapshot unverified and retries when Sysbrazo cannot be read", async () => {
    mocks.getTicketSnapshot.mockRejectedValue(new Error("provider down"))

    await expect(
      refreshSysbrazoIncident({
        affected: true,
        source: "odoo",
        sysbrazoClientIds: ["42"],
      }),
    ).rejects.toThrow("Failed to refresh Sysbrazo incident snapshots")

    expect(mocks.applyTicketSnapshot).not.toHaveBeenCalled()
    expect(mocks.invalidateTicketSnapshot).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      identityVersion: "ver-1",
    })
    expect(mocks.broadcast).toHaveBeenCalledWith("ws-1", {
      eventType: "sysbrazoTicketStatusChanged",
      data: { contactIds: ["contact-1"], conversationIds: ["conv-1"] },
    })
    expect(mocks.logger.warn).toHaveBeenCalled()
  })

  test("does not signal an expired or replaced context after a failed read", async () => {
    mocks.getTicketSnapshot.mockRejectedValue(new Error("provider down"))
    mocks.invalidateTicketSnapshot.mockResolvedValue(false)

    await expect(
      refreshSysbrazoIncident({
        affected: true,
        source: "odoo",
        sysbrazoClientIds: ["42"],
      }),
    ).rejects.toThrow("Failed to refresh Sysbrazo incident snapshots")

    expect(mocks.broadcast).not.toHaveBeenCalled()
  })

  test("does not touch conversations without an active context", async () => {
    mocks.listActiveContexts.mockResolvedValue([])

    await refreshSysbrazoIncident({
      affected: true,
      source: "redmine",
      sysbrazoClientIds: ["999"],
    })

    expect(mocks.getTicketSnapshot).not.toHaveBeenCalled()
    expect(mocks.broadcast).not.toHaveBeenCalled()
  })

  test("refreshes contexts beyond the first page", async () => {
    const firstPage = Array.from({ length: 500 }, (_, index) => ({
      ...context,
      id: String(index + 1),
      conversationId: `conv-${index + 1}`,
    }))
    mocks.listActiveContexts
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValueOnce([
        { ...context, id: "501", conversationId: "conv-501" },
      ])

    await refreshSysbrazoIncident({
      affected: true,
      source: "odoo",
      sysbrazoClientIds: ["42"],
    })

    expect(mocks.listActiveContexts).toHaveBeenNthCalledWith(2, {
      sysbrazoClientIds: ["42"],
      limit: 500,
      afterId: "500",
    })
    expect(mocks.applyTicketSnapshot).toHaveBeenCalledTimes(501)
    expect(mocks.applyTicketSnapshot).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conv-501",
      identityVersion: "ver-1",
      snapshot,
    })
  })

  test("shares one snapshot across conversations of the same client", async () => {
    mocks.listActiveContexts
      .mockResolvedValueOnce([
        { ...context, conversationId: "conv-1", contactId: "contact-1" },
        { ...context, conversationId: "conv-2", contactId: "contact-1" },
      ])
      .mockResolvedValueOnce([
        {
          ...context,
          conversationId: "conv-3",
          contactId: "contact-2",
          sysbrazoClientId: "43",
        },
      ])

    await refreshSysbrazoIncident({
      affected: true,
      source: "odoo",
      sysbrazoClientIds: ["42", "43"],
    })

    expect(mocks.getTicketSnapshot).toHaveBeenCalledTimes(2)
    expect(mocks.applyTicketSnapshot).toHaveBeenCalledTimes(3)
  })

  test("does not share snapshots for the same client across workspaces", async () => {
    const otherSnapshot = {
      ...snapshot,
      hasOpenTicket: false,
      hasMassiveIncident: false,
      openTicketCount: 0,
      openTicketDisplayIds: [],
    }
    mocks.listActiveContexts.mockResolvedValue([
      context,
      { ...context, conversationId: "conv-2" },
      {
        ...context,
        workspaceId: "ws-2",
        conversationId: "conv-3",
        identityVersion: "ver-2",
      },
    ])
    mocks.getTicketSnapshot.mockImplementation(({ workspaceId }) =>
      Promise.resolve(workspaceId === "ws-1" ? snapshot : otherSnapshot),
    )

    await refreshSysbrazoIncident({
      affected: true,
      source: "odoo",
      sysbrazoClientIds: ["42"],
    })

    expect(mocks.getTicketSnapshot).toHaveBeenCalledTimes(2)
    expect(mocks.getTicketSnapshot).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      documentId: "1045",
      sysbrazoClientId: "42",
    })
    expect(mocks.getTicketSnapshot).toHaveBeenCalledWith({
      workspaceId: "ws-2",
      documentId: "1045",
      sysbrazoClientId: "42",
    })
    expect(mocks.applyTicketSnapshot).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      identityVersion: "ver-1",
      snapshot,
    })
    expect(mocks.applyTicketSnapshot).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conv-2",
      identityVersion: "ver-1",
      snapshot,
    })
    expect(mocks.applyTicketSnapshot).toHaveBeenCalledWith({
      workspaceId: "ws-2",
      conversationId: "conv-3",
      identityVersion: "ver-2",
      snapshot: otherSnapshot,
    })
  })
})
