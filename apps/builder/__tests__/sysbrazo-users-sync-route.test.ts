// @vitest-environment node

import { beforeEach, describe, expect, test, vi } from "vitest"

const {
  mockUpsertSyncedUser,
  mockDeactivateSyncedUser,
  mockFindByEmail,
  mockAuthAuditRecord,
  mockReactivateSyncedUser,
  mockDeleteUnverified,
  mockRequestPasswordSetup,
  mockLogger,
} = vi.hoisted(() => ({
  mockUpsertSyncedUser: vi.fn(),
  mockDeactivateSyncedUser: vi.fn(),
  mockFindByEmail: vi.fn(),
  mockAuthAuditRecord: vi.fn(),
  mockReactivateSyncedUser: vi.fn(),
  mockDeleteUnverified: vi.fn(async () => undefined),
  mockRequestPasswordSetup: vi.fn(async () => undefined),
  mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

vi.mock("@chatbotx.io/business", () => ({
  authAuditService: { record: mockAuthAuditRecord },
  userService: {
    upsertSyncedUser: mockUpsertSyncedUser,
    deactivateSyncedUser: mockDeactivateSyncedUser,
    findByEmail: mockFindByEmail,
    reactivateSyncedUser: mockReactivateSyncedUser,
    deleteUnverifiedPlatformUser: mockDeleteUnverified,
  },
}))
vi.mock("@chatbotx.io/auth/password-setup", () => ({
  requestPasswordSetup: mockRequestPasswordSetup,
}))
vi.mock("@/env", () => ({
  env: { NEXT_PUBLIC_BUILDER_URL: "https://portal.test" },
}))
vi.mock("@/lib/log", () => ({ logger: mockLogger }))

const { POST } = await import(
  "../src/app/api/internal/sysbrazo/users/sync/route"
)

const TOKEN = "sync-test-token"
const authHeader = `Bearer ${TOKEN}`

const buildRequest = (payload: unknown, authorization = authHeader) =>
  new Request("https://portal.test/api/internal/sysbrazo/users/sync", {
    method: "POST",
    headers: {
      authorization,
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  })

const upsertBody = {
  operation: "upsert",
  user: {
    name: "Juan Pérez",
    username: "jperez",
    email: "juan@fibrazo.test",
    phone: "+573001234567",
  },
}

beforeEach(() => {
  vi.clearAllMocks()
  process.env.SYSBRAZO_SYNC_TOKEN = TOKEN
  mockFindByEmail.mockResolvedValue({
    id: "123",
    tenantId: "1",
    name: "Juan",
    email: "a@b.co",
  })
})

describe("sysbrazo users sync route", () => {
  test("rejects requests without/invalid bearer token", async () => {
    const missing = await POST(buildRequest(upsertBody, ""))
    expect(missing.status).toBe(401)

    const wrong = await POST(buildRequest(upsertBody, "Bearer not-the-token"))
    expect(wrong.status).toBe(401)

    expect(mockUpsertSyncedUser).not.toHaveBeenCalled()
  })

  test("rejects invalid payload with 400", async () => {
    const res = await POST(
      buildRequest({ operation: "upsert", user: { email: "nope" } }),
    )
    expect(res.status).toBe(400)
    expect(mockUpsertSyncedUser).not.toHaveBeenCalled()
  })

  test("upsert create sends the invitation email exactly once", async () => {
    mockUpsertSyncedUser.mockResolvedValue({
      result: "created",
      user: { id: "u1", email: "juan@fibrazo.test" },
    })

    const res = await POST(buildRequest(upsertBody))

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, result: "created" })
    expect(mockRequestPasswordSetup).toHaveBeenCalledTimes(1)
    expect(mockDeleteUnverified).not.toHaveBeenCalled()
  })

  test("upsert update never re-sends the invitation", async () => {
    mockUpsertSyncedUser.mockResolvedValue({
      result: "updated",
      user: { id: "u1", email: "juan@fibrazo.test" },
    })

    const res = await POST(buildRequest(upsertBody))

    expect(res.status).toBe(200)
    expect(mockRequestPasswordSetup).not.toHaveBeenCalled()
  })

  test("upsert create with failing invitation rolls back the unverified row", async () => {
    mockUpsertSyncedUser.mockResolvedValue({
      result: "created",
      user: { id: "u1", email: "juan@fibrazo.test" },
    })
    mockRequestPasswordSetup.mockRejectedValueOnce(new Error("smtp down"))

    const res = await POST(buildRequest(upsertBody))

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ ok: false, error: "invite_failed" })
    expect(mockDeleteUnverified).toHaveBeenCalledWith("u1")
  })

  test("deactivate maps service outcomes to http codes", async () => {
    const resolve = (value: string) =>
      mockDeactivateSyncedUser.mockResolvedValue(value as never)

    resolve("deactivated")
    expect(
      (
        await POST(
          buildRequest({ operation: "deactivate", user: { email: "a@b.co" } }),
        )
      ).status,
    ).toBe(200)

    resolve("already_in_state")
    expect(
      (
        await POST(
          buildRequest({ operation: "deactivate", user: { email: "a@b.co" } }),
        )
      ).status,
    ).toBe(200)
    expect(mockAuthAuditRecord).toHaveBeenCalledTimes(1)

    resolve("user_not_found")
    expect(
      (
        await POST(
          buildRequest({ operation: "deactivate", user: { email: "a@b.co" } }),
        )
      ).status,
    ).toBe(404)

    resolve("protected_user")
    const protectedRes = await POST(
      buildRequest({ operation: "deactivate", user: { email: "a@b.co" } }),
    )
    expect(protectedRes.status).toBe(409)
  })

  test("records only an actual deactivation with the original actor's origin", async () => {
    mockDeactivateSyncedUser.mockResolvedValue("deactivated")
    const response = await POST(
      buildRequest({
        operation: "deactivate",
        user: { email: "a@b.co" },
        actor: {
          name: "Admin Sysbrazo",
          email: "admin@fibrazo.test",
          occurredAt: "2026-11-10T16:00:00Z",
          ipAddress: "203.0.113.2",
          country: "co",
        },
      }),
    )
    expect(response.status).toBe(200)
    expect(mockAuthAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "1",
        event: "user_deactivated",
        result: "success",
        country: "co",
        ipAddress: "203.0.113.2",
        targetUserId: "123",
        actorUserEmail: "admin@fibrazo.test",
        createdAt: new Date("2026-11-10T16:00:00Z"),
      }),
    )
  })

  test("rejects malformed actor origin and never logs a reseller account", async () => {
    mockDeactivateSyncedUser.mockResolvedValue("deactivated")
    const invalid = await POST(
      buildRequest({
        operation: "deactivate",
        user: { email: "a@b.co" },
        actor: { name: "Admin", email: "admin@b.co", ipAddress: "spoofed" },
      }),
    )
    expect(invalid.status).toBe(400)
    expect(mockDeactivateSyncedUser).not.toHaveBeenCalled()
    mockFindByEmail.mockResolvedValue({
      id: "456",
      tenantId: "2",
      name: "Reseller",
      email: "a@b.co",
    })
    const res = await POST(
      buildRequest({ operation: "deactivate", user: { email: "a@b.co" } }),
    )
    expect(res.status).toBe(200)
    expect(mockAuthAuditRecord).not.toHaveBeenCalled()
  })

  test("reactivate returns 404 for unknown user and 200 for success", async () => {
    mockReactivateSyncedUser.mockResolvedValue("user_not_found")
    const notFound = await POST(
      buildRequest({ operation: "reactivate", user: { email: "a@b.co" } }),
    )
    expect(notFound.status).toBe(404)

    mockReactivateSyncedUser.mockResolvedValue("reactivated")
    const ok = await POST(
      buildRequest({ operation: "reactivate", user: { email: "a@b.co" } }),
    )
    expect(ok.status).toBe(200)
  })
})
