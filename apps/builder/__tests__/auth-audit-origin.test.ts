import { beforeEach, describe, expect, test, vi } from "vitest"

const { record } = vi.hoisted(() => ({ record: vi.fn() }))
vi.mock("@chatbotx.io/business", () => ({ authAuditService: { record } }))
vi.mock("@/lib/log", () => ({ logger: { warn: vi.fn() } }))

import {
  recordAuthAuditEvent,
  recordAuthAuditFallback,
  resolveAuthAuditOrigin,
} from "@/lib/auth/auth-audit-origin"

const request = (url = "https://app.example.com/api/auth/sign-in/email") =>
  new Request(url, {
    method: "POST",
    headers: {
      "cf-connecting-ip": "198.51.100.4",
      "cf-ipcountry": "CO",
      "x-forwarded-for": "203.0.113.1",
      "user-agent": "Example Browser",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      email: "a@example.com",
      password: "not-an-audit-field",
    }),
  })

describe("auth audit request origin", () => {
  beforeEach(() => record.mockReset())

  test("lee IP y país de los headers que sobrevivieron al ingress", () => {
    expect(resolveAuthAuditOrigin(request())).toEqual({
      country: "co",
      ipAddress: "198.51.100.4",
      userAgent: "Example Browser",
    })

    const ar = request()
    ar.headers.set("cf-ipcountry", "AR")
    expect(resolveAuthAuditOrigin(ar).country).toBe("ar")
  })

  test("descarta una IP inválida y no le asigna país", () => {
    const forged = request()
    forged.headers.set("cf-connecting-ip", "bogus,198.51.100.4")
    expect(resolveAuthAuditOrigin(forged)).toMatchObject({
      country: "unknown",
      ipAddress: undefined,
    })
  })

  test("conserva la IP cuando el país queda fuera de CO/AR", () => {
    const unknownCountry = request()
    unknownCountry.headers.set("cf-ipcountry", "XX")
    expect(resolveAuthAuditOrigin(unknownCountry)).toMatchObject({
      country: "unknown",
      ipAddress: "198.51.100.4",
    })

    const noCountry = request()
    noCountry.headers.delete("cf-ipcountry")
    expect(resolveAuthAuditOrigin(noCountry)).toMatchObject({
      country: "unknown",
      ipAddress: "198.51.100.4",
    })
  })

  test("sin headers de Cloudflare el registro queda sin IP ni país", () => {
    const local = new Request("http://localhost:3123/api/auth/sign-in/email", {
      method: "POST",
      headers: { "user-agent": "Example Browser" },
    })
    expect(resolveAuthAuditOrigin(local)).toEqual({
      country: "unknown",
      userAgent: "Example Browser",
    })
  })

  test("rejects non-root tenants before calling the business service", async () => {
    await recordAuthAuditEvent(
      {
        tenantId: "2",
        event: "sign_in_rejected",
        result: "rejected",
        method: "email",
      },
      request(),
    )
    expect(record).not.toHaveBeenCalled()
  })

  test("registra el origen resuelto y no bloquea si el insert falla", async () => {
    record.mockRejectedValueOnce(new Error("database down"))
    await expect(
      recordAuthAuditEvent(
        {
          tenantId: "1",
          event: "sign_in_rejected",
          result: "rejected",
          method: "email",
        },
        request(),
      ),
    ).resolves.toBeUndefined()
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        country: "co",
        ipAddress: "198.51.100.4",
        userAgent: "Example Browser",
        tenantId: "1",
      }),
    )
  })

  test("bounds a stalled audit insert instead of hanging sign-in", async () => {
    vi.useFakeTimers()
    try {
      record.mockImplementationOnce(
        () =>
          new Promise<void>(() => {
            // Simulate a stalled INSERT that never settles.
          }),
      )
      const pending = recordAuthAuditEvent(
        { tenantId: "1", event: "sign_in_success", result: "success" },
        request(),
      )
      await vi.advanceTimersByTimeAsync(1500)
      await expect(pending).resolves.toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  test("fallback records pre-dispatch failures once without passwords", async () => {
    const attempt = request()
    await recordAuthAuditFallback(
      attempt,
      "1",
      new Response(null, { status: 400 }),
    )
    await recordAuthAuditFallback(
      attempt,
      "1",
      new Response(null, { status: 400 }),
    )
    expect(record).toHaveBeenCalledTimes(1)
    expect(record.mock.calls[0]?.[0]).toMatchObject({
      event: "sign_in_rejected",
      attemptedIdentifier: "a@example.com",
      country: "co",
      ipAddress: "198.51.100.4",
    })
    expect(JSON.stringify(record.mock.calls)).not.toContain(
      "not-an-audit-field",
    )
  })

  test("does not duplicate a rejected sign-in that the after-hook recorded", async () => {
    const attempt = request()
    await recordAuthAuditEvent(
      {
        tenantId: "1",
        event: "sign_in_rejected",
        result: "rejected",
        method: "email",
      },
      attempt,
    )
    await recordAuthAuditFallback(
      attempt,
      "1",
      new Response(null, { status: 401 }),
    )
    expect(record).toHaveBeenCalledTimes(1)
  })
})
