import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  handler: vi.fn(),
  getSession: vi.fn(),
  record: vi.fn(),
  fallback: vi.fn(),
  tenant: vi.fn(),
  social: vi.fn(),
  relay: vi.fn(),
}))

vi.mock("@chatbotx.io/auth/server", () => ({
  SOCIAL_PROVIDERS: ["google", "facebook"],
}))
vi.mock("@chatbotx.io/auth/tenant", () => ({
  withTenant: (_tenant: string, fn: () => Promise<Response>) => fn(),
  resolveTenantByDomain: mocks.tenant,
  resolveTenantFromOAuthState: mocks.tenant,
  resolveOAuthStateCallbackURL: vi.fn().mockResolvedValue(null),
}))
vi.mock("@chatbotx.io/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@chatbotx.io/utils")>()),
  getPublicUrlFromRequest: (req: Request) => new URL(req.url),
}))
vi.mock("@/lib/auth/auth", () => ({
  auth: { handler: mocks.handler, api: { getSession: mocks.getSession } },
}))
vi.mock("@/lib/auth/auth-instances", () => ({
  getSocialAuthForTenant: mocks.social,
}))
vi.mock("@/lib/auth/auth-audit-origin", () => ({
  recordAuthAuditEvent: mocks.record,
  recordAuthAuditFallback: mocks.fallback,
}))
vi.mock("@/lib/auth-redirect", () => ({
  rewriteAuthRedirectToPublicHost: (_req: Request, res: Response) => res,
}))
vi.mock("@/lib/oauth-referer", () => ({ resolveRelayTarget: mocks.relay }))

import { POST } from "@/app/api/auth/[...all]/route"

describe("auth route audit integration", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.tenant.mockResolvedValue("1")
    mocks.handler.mockResolvedValue(Response.json({ success: true }))
    mocks.getSession.mockResolvedValue({
      user: { id: "7", name: "A", email: "a@example.com" },
    })
  })

  test("snapshots the user before explicit sign-out, then records after success", async () => {
    const request = new Request("https://app.example.com/api/auth/sign-out", {
      method: "POST",
    })
    const response = await POST(request)
    expect(response.status).toBe(200)
    expect(mocks.getSession).toHaveBeenCalledWith({ headers: request.headers })
    expect(mocks.record).toHaveBeenCalledWith(
      {
        tenantId: "1",
        event: "sign_out",
        result: "success",
        userId: "7",
        userName: "A",
        userEmail: "a@example.com",
      },
      request,
    )
    expect(mocks.getSession.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.handler.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    )
  })

  test("does not record sign-out on failed response or non-root tenant", async () => {
    mocks.handler.mockResolvedValueOnce(new Response(null, { status: 401 }))
    await POST(
      new Request("https://app.example.com/api/auth/sign-out", {
        method: "POST",
      }),
    )
    expect(mocks.record).not.toHaveBeenCalled()
    mocks.tenant.mockResolvedValueOnce("2")
    await POST(
      new Request("https://app.example.com/api/auth/sign-out", {
        method: "POST",
      }),
    )
    expect(mocks.record).not.toHaveBeenCalled()
    expect(mocks.getSession).toHaveBeenCalledTimes(1)
  })
})
