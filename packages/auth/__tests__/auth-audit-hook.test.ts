import { APIError } from "better-auth"
import { beforeEach, describe, expect, test, vi } from "vitest"

const { betterAuthMock, listActiveDomains } = vi.hoisted(() => ({
  betterAuthMock: vi.fn((config: Record<string, unknown>) => config),
  listActiveDomains: vi.fn(),
}))

vi.mock("better-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("better-auth")>()),
  betterAuth: betterAuthMock,
}))
vi.mock("better-auth/adapters/drizzle", () => ({ drizzleAdapter: () => ({}) }))
vi.mock("better-auth/next-js", () => ({
  nextCookies: () => ({ id: "next-cookies" }),
}))
vi.mock("better-auth/plugins", () => ({
  anonymous: () => ({ id: "anonymous" }),
  bearer: () => ({ id: "bearer" }),
  magicLink: () => ({ id: "magic-link" }),
  oneTimeToken: () => ({ id: "one-time-token" }),
}))
vi.mock("@chatbotx.io/database/client", () => ({ db: {} }))
vi.mock("@chatbotx.io/database/schema", () => ({
  ROOT_TENANT_ID: "1",
  accountModel: {},
  sessionModel: {},
  userModel: {},
  verificationModel: {},
}))
vi.mock("@chatbotx.io/business", () => ({
  customDomainService: { listActiveDomains },
  platformCredentialService: { findDecryptedPlatform: vi.fn() },
}))
vi.mock("@chatbotx.io/utils", () => ({
  createId: () => "id",
  getPublicOriginFromRequest: vi.fn(),
}))
vi.mock("@chatbotx.io/mail", () => ({
  DEFAULT_FORGOT_PASSWORD_SUBJECT: "reset",
  DEFAULT_MAGIC_LINK_SUBJECT: "magic",
  DEFAULT_SIGNUP_SUBJECT: "signup",
  sendMagicLink: vi.fn(),
  sendResetPassword: vi.fn(),
  sendSignUpVerification: vi.fn(),
}))

type CapturedConfig = {
  hooks: { after: (ctx: unknown) => Promise<unknown> }
}

describe("better-auth after-hook audit wiring", () => {
  beforeEach(() => {
    vi.stubEnv("SKIP_ENV_CHECK", "true")
    vi.stubEnv("NEXT_PHASE", "phase-production-build")
    vi.stubEnv("NEXT_PUBLIC_BUILDER_URL", "https://app.example.com")
    vi.stubEnv("BETTER_AUTH_SECRET", "test-secret")
    betterAuthMock.mockClear()
  })

  test("fires on a rejected sign-in and swallows audit callback errors", async () => {
    const { createAuth } = await import("../src/server")
    const onAuthAuditEvent = vi
      .fn()
      .mockRejectedValue(new Error("audit failed"))
    createAuth({ onAuthAuditEvent })
    const config = betterAuthMock.mock.calls[0]?.[0] as CapturedConfig
    const request = new Request(
      "https://app.example.com/api/auth/sign-in/email",
      { method: "POST" },
    )
    await expect(
      config.hooks.after({
        path: "/sign-in/email",
        body: { email: "missing@example.com", password: "secret" },
        request,
        context: {
          returned: new APIError("UNAUTHORIZED", {
            code: "INVALID_EMAIL_OR_PASSWORD",
          }),
        },
      }),
    ).resolves.toBeUndefined()
    expect(onAuthAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "sign_in_rejected",
        attemptedIdentifier: "missing@example.com",
        tenantId: "1",
      }),
      request,
    )
  })
})
