import { PgDialect } from "drizzle-orm/pg-core"
import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  insert: vi.fn(),
  values: vi.fn(),
  select: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock("@chatbotx.io/database/client", () => ({
  db: {
    insert: (...args: unknown[]) => mocks.insert(...args),
    select: (...args: unknown[]) => mocks.select(...args),
  },
}))

vi.mock("../src/logger", () => ({
  logger: { error: (...args: unknown[]) => mocks.loggerError(...args) },
}))

const { authAuditService } = await import("../src/auth-audit/service")
const COUNTRY_AND_EVENT_PATTERN =
  /"country" = \$\d+\) and \("AuthAuditLog"\."event" = \$\d+/

beforeEach(() => {
  for (const mock of Object.values(mocks)) {
    mock.mockReset()
  }
  mocks.insert.mockReturnValue({ values: mocks.values })
  mocks.select.mockReturnValue({ from: () => ({ where: mocks.where }) })
  mocks.where.mockReturnValue({ orderBy: mocks.orderBy })
  mocks.orderBy.mockReturnValue({ limit: mocks.limit })
  mocks.limit.mockResolvedValue([])
})

describe("platform authentication audit", () => {
  test("does not write reseller-tenant events", async () => {
    await authAuditService.record({
      tenantId: "2",
      event: "sign_in_rejected",
      result: "rejected",
      country: "unknown",
    })
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  test("inserts once without a mutable update path", async () => {
    await authAuditService.record({
      tenantId: "1",
      event: "sign_in_rejected",
      result: "rejected",
      country: "ar",
      attemptedIdentifier: "absent@example.com",
    })
    expect(mocks.insert).toHaveBeenCalledOnce()
    expect(mocks.values).toHaveBeenCalledWith({
      event: "sign_in_rejected",
      result: "rejected",
      country: "ar",
      attemptedIdentifier: "absent@example.com",
    })
  })

  test("logs insert failures without breaking sign-in", async () => {
    mocks.values.mockRejectedValueOnce(new Error("database unavailable"))
    await expect(
      authAuditService.record({
        tenantId: "1",
        event: "sign_in_success",
        result: "success",
        country: "unknown",
      }),
    ).resolves.toBeUndefined()
    expect(mocks.loggerError).toHaveBeenCalledOnce()
  })

  test("paginates in stable order and returns a cursor for the export", async () => {
    const first = {
      id: "9",
      createdAt: new Date("2026-11-10T12:00:00Z"),
      cursorCreatedAt: "2026-11-10T12:00:00.123456Z",
    }
    const second = {
      id: "8",
      createdAt: first.createdAt,
      cursorCreatedAt: first.cursorCreatedAt,
    }
    mocks.limit.mockResolvedValueOnce([first, second])
    const result = await authAuditService.listAuthAuditLogs({ limit: 1 })
    expect(result).toEqual({
      items: [{ id: first.id, createdAt: first.createdAt }],
      nextCursor: { createdAt: first.cursorCreatedAt, id: "9" },
    })
    expect(mocks.limit).toHaveBeenCalledWith(2)
    const projection = mocks.select.mock.calls[0]?.[0]
    expect(
      new PgDialect().sqlToQuery(projection.cursorCreatedAt).sql,
    ).toContain("SS.US")
    expect(mocks.orderBy).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
    )
  })

  test("combines user, country, date and event filters with AND", async () => {
    await authAuditService.listAuthAuditLogs({
      limit: 25,
      filters: {
        user: "ana@example.com",
        country: "co",
        event: "sign_in_rejected",
        from: new Date("2026-11-01T00:00:00Z"),
        to: new Date("2026-11-10T00:00:00Z"),
      },
    })
    const predicate = mocks.where.mock.calls[0]?.[0]
    const { sql, params } = new PgDialect().sqlToQuery(predicate)
    expect(sql).toMatch(COUNTRY_AND_EVENT_PATTERN)
    expect(sql).toContain(" or ")
    expect(sql).toContain(">=")
    expect(sql).toContain("<=")
    expect(params).toContain("co")
    expect(params).toContain("sign_in_rejected")
  })

  test("rejects malformed cursors before querying", async () => {
    await expect(
      authAuditService.listAuthAuditLogs({
        limit: 50,
        cursor: { createdAt: "bogus", id: "not-an-id" },
      }),
    ).rejects.toThrow("Invalid audit cursor")
    expect(mocks.select).not.toHaveBeenCalled()
  })

  test("preserves microseconds and rejects out-of-range PostgreSQL IDs", async () => {
    await authAuditService.listAuthAuditLogs({
      limit: 50,
      cursor: { createdAt: "2026-11-10T12:00:00.123456Z", id: "123" },
    })
    const { sql, params } = new PgDialect().sqlToQuery(
      mocks.where.mock.calls[0]?.[0],
    )
    expect(sql).toContain("::timestamptz")
    expect(params).toContain("2026-11-10T12:00:00.123456Z")
    await expect(
      authAuditService.listAuthAuditLogs({
        limit: 50,
        cursor: {
          createdAt: "2026-11-10T12:00:00.123456Z",
          id: "9223372036854775808",
        },
      }),
    ).rejects.toThrow("Invalid audit cursor")
  })
})
