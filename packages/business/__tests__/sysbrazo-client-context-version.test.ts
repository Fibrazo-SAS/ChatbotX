import { PgDialect } from "drizzle-orm/pg-core"
import { beforeEach, describe, expect, test, vi } from "vitest"

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const mocks = vi.hoisted(() => ({
  insert: vi.fn(),
  values: vi.fn(),
  onConflictDoUpdate: vi.fn(),
  insertReturning: vi.fn(),
  update: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
  updateReturning: vi.fn(),
  invalidate: vi.fn(),
}))

vi.mock("@chatbotx.io/database/client", async () => ({
  ...(await import("drizzle-orm")),
  db: { insert: mocks.insert, update: mocks.update },
}))
vi.mock("@chatbotx.io/database/repositories", () => ({
  createMessageRepository: vi.fn(),
}))
vi.mock("@chatbotx.io/filesystem", () => ({ uploader: {} }))
vi.mock("@chatbotx.io/redis", () => ({
  distributedLock: {
    runExclusive: async ({ fn }: { fn: () => Promise<unknown> }) => await fn(),
  },
}))
vi.mock("../src/base.service", () => ({
  BaseService: class {
    invalidateCacheTags = mocks.invalidate
  },
}))

const { sysbrazoClientMultimediaService: service } = await import(
  "../src/sysbrazo-client-multimedia/service"
)

const base = {
  workspaceId: "1",
  conversationId: "2",
  documentId: "12345678",
  sysbrazoClientId: "A",
  now: new Date("2026-01-01T00:00:00Z"),
}
const snapshot = {
  hasOpenTicket: true,
  hasMassiveIncident: true,
  openTicketCount: 2,
  openTicketDisplayIds: ["T1", "T2"],
  ticketStatusVerified: true,
  ticketStatusCheckedAt: base.now,
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.insert.mockReturnValue({ values: mocks.values })
  mocks.values.mockReturnValue({ onConflictDoUpdate: mocks.onConflictDoUpdate })
  mocks.onConflictDoUpdate.mockReturnValue({ returning: mocks.insertReturning })
  mocks.insertReturning.mockResolvedValue([{}])
  mocks.update.mockReturnValue({ set: mocks.set })
  mocks.set.mockReturnValue({ where: mocks.where })
  mocks.where.mockReturnValue({ returning: mocks.updateReturning })
  mocks.updateReturning.mockResolvedValue([{}])
  mocks.invalidate.mockResolvedValue(undefined)
})

describe("Sysbrazo context identity version", () => {
  test("assigns a fresh UUID to every activation, including A → B → A", async () => {
    for (const sysbrazoClientId of ["A", "B", "A"]) {
      await service.activateContext({ ...base, sysbrazoClientId })
    }

    const versions = mocks.values.mock.calls.map(
      ([values]) => values.identityVersion,
    )
    expect(new Set(versions).size).toBe(3)
    for (const [index, version] of versions.entries()) {
      expect(version).toMatch(UUID_V4_PATTERN)
      expect(
        mocks.onConflictDoUpdate.mock.calls[index][0].set.identityVersion,
      ).toBe(version)
    }
  })

  test("refresh extends the context without changing its identity version", async () => {
    await service.refreshContext(base)
    expect(mocks.set).toHaveBeenCalledWith({
      activatedAt: base.now,
      expiresAt: new Date("2026-01-02T00:00:00Z"),
      updatedAt: base.now,
    })
  })

  test.each([
    undefined,
    { ...snapshot, ticketStatusVerified: false },
  ])("resets every snapshot field on a client change without a verified snapshot (%s)", async (ticketSnapshot) => {
    await service.activateContext({
      ...base,
      sysbrazoClientId: "B",
      ticketSnapshot,
    })
    const { set } = mocks.onConflictDoUpdate.mock.calls[0][0]
    const dialect = new PgDialect()
    const fields = {
      hasOpenTicket: "false",
      hasMassiveIncident: "false",
      openTicketCount: "0",
      openTicketDisplayIds: "ARRAY[]::text[]",
      ticketStatusVerified: "false",
      ticketStatusCheckedAt: "null",
    }
    for (const [field, fallback] of Object.entries(fields)) {
      const query = dialect.sqlToQuery(set[field])
      expect(query.sql).toContain(
        '"ConversationSysbrazoClientContext"."sysbrazoClientId" = $1',
      )
      expect(query.params).toEqual(["B"])
      expect(query.sql).toContain(`else ${fallback} end`)
      expect(query.sql).toContain(
        ticketSnapshot
          ? `excluded."${field}"`
          : `"ConversationSysbrazoClientContext"."${field}"`,
      )
    }
  })

  test("writes a supplied verified snapshot on insert and conflict", async () => {
    await service.activateContext({
      ...base,
      sysbrazoClientId: "B",
      ticketSnapshot: snapshot,
    })
    expect(mocks.values.mock.calls[0][0]).toMatchObject(snapshot)
    expect(mocks.onConflictDoUpdate.mock.calls[0][0].set).toMatchObject(
      snapshot,
    )
  })

  test("uses the supplied transaction for activation", async () => {
    const insert = vi.fn().mockReturnValue({ values: mocks.values })
    await service.activateContext({
      ...base,
      tx: { insert } as unknown as Parameters<
        typeof service.activateContext
      >[0]["tx"],
    })
    expect(insert).toHaveBeenCalledOnce()
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  test("invalidates only the verified snapshot of the active conversation identity", async () => {
    const input = {
      workspaceId: "1",
      conversationId: "2",
      identityVersion: "version-1",
      now: base.now,
    }

    expect(await service.invalidateTicketSnapshot(input)).toBe(true)
    expect(mocks.set).toHaveBeenCalledWith({
      ticketStatusVerified: false,
      updatedAt: base.now,
    })
    const query = new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0])
    expect(query.sql).toContain('"workspaceId"')
    expect(query.sql).toContain('"conversationId"')
    expect(query.sql).toContain('"identityVersion"')
    expect(query.sql).toContain('"expiresAt"')
    expect(query.sql).toContain('"ticketStatusVerified"')
    expect(query.params).toEqual([
      "1",
      "2",
      "version-1",
      base.now.toISOString(),
      true,
    ])
    expect(mocks.invalidate).toHaveBeenCalledWith([
      "sysbrazo-client-context:1:2",
    ])
  })

  test("does not invalidate the cache when the context is expired or replaced", async () => {
    mocks.updateReturning.mockResolvedValue([])

    expect(
      await service.invalidateTicketSnapshot({
        workspaceId: "1",
        conversationId: "2",
        identityVersion: "version-1",
        now: base.now,
      }),
    ).toBe(false)
    expect(mocks.invalidate).not.toHaveBeenCalled()
  })
})
