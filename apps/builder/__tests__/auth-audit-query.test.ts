// @vitest-environment node

import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getCurrentUserId: vi.fn(),
  canViewAuthAudit: vi.fn(),
  listAuthAuditLogs: vi.fn(),
}))

vi.mock("@chatbotx.io/business", () => ({
  authAuditService: { listAuthAuditLogs: mocks.listAuthAuditLogs },
  userService: { canViewAuthAudit: mocks.canViewAuthAudit },
}))
vi.mock("@/lib/auth/utils", () => ({
  getCurrentUserId: mocks.getCurrentUserId,
}))
vi.mock("next/navigation", () => ({
  forbidden: () => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;403")
  },
}))

const { listAuthAuditLogs } = await import(
  "../src/features/auth-audit/queries/list-auth-audit-logs"
)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getCurrentUserId.mockResolvedValue("viewer")
  mocks.canViewAuthAudit.mockResolvedValue(true)
  mocks.listAuthAuditLogs.mockResolvedValue({
    items: [],
    nextCursor: undefined,
  })
})

describe("authentication audit query boundary", () => {
  test("throws a 403 before reading records when the permission is revoked", async () => {
    mocks.canViewAuthAudit.mockResolvedValue(false)
    await expect(listAuthAuditLogs({ filters: {} })).rejects.toThrow(
      "NEXT_HTTP_ERROR_FALLBACK;403",
    )
    expect(mocks.listAuthAuditLogs).not.toHaveBeenCalled()
  })

  test("forwards all AND filters with UTC dates and a stable page cursor", async () => {
    const asOf = "2026-11-10T12:00:00.000Z"
    const filters = {
      user: "Ada",
      from: "2026-11-09T13:00:00.000Z",
      to: "2026-11-10T11:00:00.000Z",
      country: "co",
      event: "sign_in_rejected",
      result: "rejected",
      reason: "bad password",
      method: "email",
      ipAddress: "198.51.100",
    }
    const cursor = { createdAt: "2026-11-10T10:00:00.000000Z", id: "123" }
    const response = await listAuthAuditLogs({ filters, asOf, cursor })

    expect(mocks.listAuthAuditLogs).toHaveBeenCalledWith({
      filters: {
        ...filters,
        from: new Date(filters.from),
        to: new Date(filters.to),
      },
      cursor,
      asOf: new Date(asOf),
      limit: 25,
    })
    expect(response.asOf).toBe(asOf)
  })

  test("rejects malformed filters before querying the service", async () => {
    await expect(
      listAuthAuditLogs({ filters: { country: "not-a-country" } }),
    ).rejects.toThrow()
    expect(mocks.listAuthAuditLogs).not.toHaveBeenCalled()
  })

  test("validates date ranges by instant rather than by timezone text", async () => {
    await expect(
      listAuthAuditLogs({
        filters: {
          from: "2026-11-10T12:00:00-03:00",
          to: "2026-11-10T14:00:00Z",
        },
      }),
    ).rejects.toThrow()
    expect(mocks.listAuthAuditLogs).not.toHaveBeenCalled()
  })
})
