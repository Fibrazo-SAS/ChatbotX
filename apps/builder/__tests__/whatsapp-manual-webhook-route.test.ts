// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest"

const { findIntegrationWhatsappById, handleRequest, markVerified } = vi.hoisted(
  () => ({
    findIntegrationWhatsappById: vi.fn(),
    handleRequest: vi.fn(),
    markVerified: vi.fn(),
  }),
)

vi.mock("@/features/integration-whatsapp/queries", () => ({
  findIntegrationWhatsappById,
  markWhatsappWebhookVerified: markVerified,
}))

vi.mock("@/integration", () => ({
  integrations: { whatsapp: { handleRequest } },
}))

vi.mock("@/lib/log", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

vi.mock("@/lib/webhook-log", () => ({
  logWebhookRequestBody: vi.fn(),
}))

vi.mock("@chatbotx.io/worker-config", () => ({
  integrationQueue: {},
}))

const { GET, POST } = await import(
  "../src/app/integrations/whatsapp/webhook/[integrationId]/route"
)

const URL_BASE =
  "https://broker.example.com/integrations/whatsapp/webhook/int-1"

const manualRow = (clientSecret: string) => ({
  id: "int-1",
  auth: {
    verifyToken: "verify-token",
    clientSecret,
    metadata: { isManual: true, webhookVerifiedAt: "2026-01-01T00:00:00Z" },
  },
})

const asNextRequest = (url: string, init?: RequestInit) =>
  Object.assign(new Request(url, init), { nextUrl: new URL(url) }) as never

const params = { params: Promise.resolve({ integrationId: "int-1" }) }

const post = () =>
  POST(
    asNextRequest(URL_BASE, {
      method: "POST",
      headers: { "x-hub-signature-256": "sha256=abc" },
      body: "{}",
    }),
    params,
  )

beforeEach(() => {
  vi.clearAllMocks()
  handleRequest.mockResolvedValue("ok")
})

describe("manual WhatsApp webhook POST", () => {
  test("hands the stored App Secret to the handler and keeps verification on", async () => {
    findIntegrationWhatsappById.mockResolvedValue(manualRow("app-secret"))

    await post()

    expect(handleRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({
          clientSecret: "app-secret",
          allowUnsignedWebhook: false,
        }),
      }),
    )
  })

  test("only a legacy integration without a stored App Secret may skip verification", async () => {
    findIntegrationWhatsappById.mockResolvedValue(manualRow(""))

    await post()

    expect(handleRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({ allowUnsignedWebhook: true }),
      }),
    )
  })

  test("surfaces a rejected signature as a 400", async () => {
    findIntegrationWhatsappById.mockResolvedValue(manualRow("app-secret"))
    handleRequest.mockRejectedValue(new Error("Invalid webhook signature"))

    const response = await post()

    expect(response.status).toBe(400)
  })
})

describe("manual WhatsApp webhook GET handshake", () => {
  const handshake = (token: string) =>
    GET(
      asNextRequest(
        `${URL_BASE}?hub.mode=subscribe&hub.challenge=42&hub.verify_token=${token}`,
      ),
      params,
    )

  test("echoes the challenge for the right verify token", async () => {
    findIntegrationWhatsappById.mockResolvedValue(manualRow("app-secret"))

    const response = await handshake("verify-token")

    expect(response.status).toBe(200)
    expect(await response.text()).toBe("42")
    expect(markVerified).toHaveBeenCalledOnce()
  })

  test.each([
    "wrong-token",
    "verify-toke",
    "",
  ])("rejects verify token %j", async (token) => {
    findIntegrationWhatsappById.mockResolvedValue(manualRow("app-secret"))

    const response = await handshake(token)

    expect(response.status).toBe(403)
    expect(markVerified).not.toHaveBeenCalled()
  })
})
