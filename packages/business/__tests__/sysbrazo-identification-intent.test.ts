import { PgDialect } from "drizzle-orm/pg-core"
import { beforeEach, describe, expect, test, vi } from "vitest"

const UUID_PATTERN = /^[0-9a-f-]{36}$/i

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  select: vi.fn(),
  from: vi.fn(),
  selectWhere: vi.fn(),
  lock: vi.fn(),
  insert: vi.fn(),
  values: vi.fn(),
  conflict: vi.fn(),
  returning: vi.fn(),
  delete: vi.fn(),
  deleteWhere: vi.fn(),
  update: vi.fn(),
  set: vi.fn(),
  updateWhere: vi.fn(),
  invalidate: vi.fn(),
}))

vi.mock("@chatbotx.io/database/client", async () => ({
  ...(await import("drizzle-orm")),
  db: { transaction: mocks.transaction },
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

const scope = { workspaceId: "1", conversationId: "2" }
const tx = {
  select: mocks.select,
  insert: mocks.insert,
  delete: mocks.delete,
  update: mocks.update,
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.transaction.mockImplementation(async (fn) => await fn(tx))
  mocks.select.mockReturnValue({ from: mocks.from })
  mocks.from.mockReturnValue({ where: mocks.selectWhere })
  mocks.selectWhere.mockReturnValue({ for: mocks.lock })
  mocks.insert.mockReturnValue({ values: mocks.values })
  mocks.values.mockReturnValue({ onConflictDoUpdate: mocks.conflict })
  mocks.conflict.mockReturnValue({ returning: mocks.returning })
  mocks.returning.mockResolvedValue([{ id: "context" }])
  mocks.delete.mockReturnValue({ where: mocks.deleteWhere })
  mocks.deleteWhere.mockResolvedValue(undefined)
  mocks.update.mockReturnValue({ set: mocks.set })
  mocks.set.mockReturnValue({ where: mocks.updateWhere })
  mocks.updateWhere.mockResolvedValue(undefined)
  mocks.invalidate.mockResolvedValue(undefined)
})

describe("durable Sysbrazo identification intent", () => {
  test("reserves a new UUID and clears the context in one transaction", async () => {
    mocks.lock.mockResolvedValue([{ id: "2" }])
    const first = await service.reserveIdentification(scope)
    const second = await service.reserveIdentification(scope)
    expect(first).not.toBe(second)
    expect(first).toMatch(UUID_PATTERN)
    expect(mocks.transaction).toHaveBeenCalledTimes(2)
    expect(mocks.lock).toHaveBeenCalledWith("no key update")
    expect(mocks.values.mock.calls[0][0]).toMatchObject({
      ...scope,
      intentVersion: first,
    })
    expect(mocks.conflict.mock.calls[0][0].set.intentVersion).toBe(first)
    expect(mocks.deleteWhere).toHaveBeenCalledTimes(2)
    const query = new PgDialect().sqlToQuery(mocks.selectWhere.mock.calls[0][0])
    expect(query.params).toEqual([scope.conversationId, scope.workspaceId])
  })

  test("rejects a conversation outside the workspace before writing", async () => {
    mocks.lock.mockResolvedValue([])
    await expect(service.reserveIdentification(scope)).rejects.toThrow(
      "Conversation not found in workspace",
    )
    expect(mocks.insert).not.toHaveBeenCalled()
    expect(mocks.delete).not.toHaveBeenCalled()
  })

  test("does not activate an obsolete token, even when the context is absent", async () => {
    mocks.lock.mockResolvedValueOnce([{ id: "2" }]).mockResolvedValueOnce([])
    const result = await service.completeIdentification({
      ...scope,
      intentVersion: "old",
      documentId: "12345678",
      sysbrazoClientId: "A",
    })
    expect(result).toBeNull()
    expect(mocks.insert).not.toHaveBeenCalled()
    const query = new PgDialect().sqlToQuery(mocks.selectWhere.mock.calls[1][0])
    expect(query.params).toEqual([
      scope.workspaceId,
      scope.conversationId,
      "old",
    ])
    expect(mocks.lock).toHaveBeenCalledWith("update")
  })

  test("activates under the locked current token using the same transaction", async () => {
    mocks.lock
      .mockResolvedValueOnce([{ id: "2" }])
      .mockResolvedValueOnce([{ intentVersion: "current" }])
    const result = await service.completeIdentification({
      ...scope,
      intentVersion: "current",
      documentId: "12345678",
      sysbrazoClientId: "A",
    })
    expect(result).toEqual({ id: "context" })
    expect(mocks.values.mock.calls[0][0]).toMatchObject({
      ...scope,
      documentId: "12345678",
      sysbrazoClientId: "A",
      identityVersion: expect.any(String),
    })
    expect(mocks.values.mock.calls[0][0].identityVersion).not.toBe("current")
    expect(mocks.set).toHaveBeenCalledWith({
      intentVersion: expect.any(String),
      updatedAt: expect.any(Date),
    })
  })

  test("does not complete an old request after an intervening activation and reservation", async () => {
    // Simulate the database rejecting the old token after the context was
    // activated and deleted again; context absence is not the version check.
    mocks.lock.mockResolvedValueOnce([{ id: "2" }])
    const old = await service.reserveIdentification(scope)
    mocks.lock
      .mockResolvedValueOnce([{ id: "2" }])
      .mockResolvedValueOnce([{ intentVersion: old }])
    await service.completeIdentification({
      ...scope,
      intentVersion: old,
      documentId: "12345678",
      sysbrazoClientId: "A",
    })
    mocks.lock.mockResolvedValueOnce([{ id: "2" }])
    const latest = await service.reserveIdentification(scope)
    expect(latest).not.toBe(old)
    mocks.insert.mockClear()
    mocks.lock.mockResolvedValueOnce([{ id: "2" }]).mockResolvedValueOnce([])
    await expect(
      service.completeIdentification({
        ...scope,
        intentVersion: old,
        documentId: "12345678",
        sysbrazoClientId: "A",
      }),
    ).resolves.toBeNull()
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  test("backfill locks intent then requires both context id and identity version", async () => {
    mocks.lock
      .mockResolvedValueOnce([{ contactId: "contact" }])
      .mockResolvedValueOnce([{ id: "intent" }])
      .mockResolvedValueOnce([])
    const result = await service.associateRecentAttachmentsForConfirmedContext({
      ...scope,
      attachmentIds: ["attachment"],
      contextId: "context",
      expectedIdentityVersion: "old-identity",
    })
    expect(result).toBe(0)
    expect(mocks.transaction).toHaveBeenCalledOnce()
    expect(mocks.lock).toHaveBeenNthCalledWith(1, "no key update")
    expect(mocks.lock).toHaveBeenNthCalledWith(2, "update")
    expect(mocks.lock).toHaveBeenNthCalledWith(3, "update")
    const query = new PgDialect().sqlToQuery(mocks.selectWhere.mock.calls[2][0])
    expect(query.params).toContain("context")
    expect(query.params).toContain("old-identity")
    expect(mocks.insert).not.toHaveBeenCalled()
  })
})
