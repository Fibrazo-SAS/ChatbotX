// @vitest-environment node

import { beforeEach, describe, expect, test, vi } from "vitest"

const { getSession, logError } = vi.hoisted(() => ({
  getSession: vi.fn(),
  logError: vi.fn(),
}))

vi.mock("@/lib/auth/auth", () => ({
  auth: { api: { getSession } },
}))
vi.mock("@/lib/log", () => ({
  logger: { error: logError },
}))
vi.mock("@/routers", async () => {
  const { os } = await import("@orpc/server")
  return {
    router: {
      error: os.route({ method: "GET", path: "/testing-error" }).handler(() => {
        throw new Error("test error")
      }),
    },
  }
})
vi.mock("@/polyfill", () => ({}))

import { GET, POST } from "@/app/api/[[...rest]]/route"

describe("full API reference authentication", () => {
  beforeEach(() => {
    getSession.mockReset()
    getSession.mockResolvedValue(null)
  })

  test.each([
    "/api",
    "/api/",
  ])("redirects unauthenticated requests for %s to sign-in", async (path) => {
    const response = await GET(
      new Request(`https://example.com${path}`, {
        headers: { host: "example.com" },
      }),
    )

    expect(response.status).toBe(307)
    const location = new URL(
      response.headers.get("location") as string,
      "https://example.com",
    )
    expect(location.pathname).toBe("/auth/sign-in")
    expect(location.searchParams.get("callbackURL")).toBe("/api")
    expect(response.headers.get("cache-control")).toBe("private, no-store")
  })

  test.each([
    "/api/spec.json",
    "/api/spec.json/",
  ])("rejects unauthenticated requests for %s without exposing the schema", async (path) => {
    const response = await GET(new Request(`https://example.com${path}`))

    expect(response.status).toBe(401)
    expect(await response.text()).toBe("Unauthorized")
    expect(response.headers.get("cache-control")).toBe("private, no-store")
  })

  test("does not trust an invalid session cookie", async () => {
    const request = new Request("https://example.com/api/spec.json", {
      headers: { cookie: "better-auth.session_token=invalid" },
    })

    const response = await GET(request)

    expect(getSession).toHaveBeenCalledWith({ headers: request.headers })
    expect(response.status).toBe(401)
  })

  test.each([
    ["/api", 307],
    ["/api/", 307],
    ["/api/spec.json", 401],
    ["/api/spec.json/", 401],
  ])("rejects anonymous sessions for %s", async (path, status) => {
    getSession.mockResolvedValue({ user: { id: "guest", isAnonymous: true } })

    const response = await GET(new Request(`https://example.com${path}`))

    expect(response.status).toBe(status)
  })

  test("fails closed when the session has no anonymous status", async () => {
    getSession.mockResolvedValue({ user: { id: "user-1" } })

    const response = await GET(new Request("https://example.com/api/spec.json"))

    expect(response.status).toBe(401)
  })

  test("does not use forwarded host headers in the sign-in redirect", async () => {
    const response = await GET(
      new Request("https://example.com/api", {
        headers: { "x-forwarded-host": "attacker.example" },
      }),
    )

    expect(response.headers.get("location")).toBe(
      "/auth/sign-in?callbackURL=%2Fapi",
    )
  })

  test("logs errors from API procedures", async () => {
    const response = await GET(
      new Request("https://example.com/api/testing-error"),
    )

    expect(response.status).toBe(500)
    expect(logError).toHaveBeenCalled()
  })

  test.each([
    "/api",
    "/api/",
    "/api/spec.json",
    "/api/spec.json/",
  ])("serves %s to a user with a valid session without caching", async (path) => {
    getSession.mockResolvedValue({
      user: { id: "user-1", isAnonymous: false },
    })

    const response = await GET(new Request(`https://example.com${path}`))

    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    if (path.includes("spec.json")) {
      expect(await response.json()).toHaveProperty("openapi")
    } else {
      expect(await response.text()).toContain("Scalar.createApiReference")
    }
  })

  test.each([
    "/api/v1/example",
    "/api/public-spec.json",
    "/api/scalar-ui",
  ])("does not apply the reference session guard to %s", async (path) => {
    const response = await POST(
      new Request(`https://example.com${path}`, { method: "POST" }),
    )

    expect(getSession).not.toHaveBeenCalled()
    expect(response.status).toBe(404)
  })
})
