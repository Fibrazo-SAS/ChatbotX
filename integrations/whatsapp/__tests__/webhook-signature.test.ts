import { describe, expect, test, vi } from "vitest"
import {
  metaSignature,
  signedWebhookRequest,
  TEST_APP_SECRET,
} from "./signed-webhook-request"

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock("../src/lib/logger", () => ({ logger: mockLogger }))

vi.mock("whatsapp-api-js/middleware/next", () => ({
  WhatsAppAPI: class {
    on: { sent?: () => void } = {}

    get = vi.fn()

    handle_post = vi.fn(() => {
      queueMicrotask(() => {
        this.on.sent?.()
      })
      return Promise.resolve(200)
    })
  },
}))

const { webhookHandler } = await import("../src/handlers/webhook")
const { verifyWhatsappSignature } = await import("../src/lib/webhook-signature")

const coexistBody = JSON.stringify({
  object: "whatsapp_business_account",
  entry: [
    {
      changes: [
        {
          field: "history",
          value: {
            metadata: { phone_number_id: "phone-1" },
            history: [{ dummy: true }],
          },
        },
      ],
    },
  ],
})

const encode = (text: string) => new TextEncoder().encode(text).buffer

const run = (input: {
  req: Request
  config: Record<string, unknown>
  queueAdd: ReturnType<typeof vi.fn>
}) =>
  webhookHandler({
    config: { verifyToken: "verify", ...input.config },
    req: input.req,
    queue: { add: input.queueAdd },
  } as unknown as Parameters<typeof webhookHandler>[0])

describe("verifyWhatsappSignature", () => {
  test("accepts the HMAC of the exact body under the app secret", async () => {
    await expect(
      verifyWhatsappSignature({
        rawBody: encode(coexistBody),
        signatureHeader: metaSignature(coexistBody),
        appSecret: TEST_APP_SECRET,
      }),
    ).resolves.toBe(true)
  })

  test("hashes raw bytes, so non-ASCII payloads verify", async () => {
    const body = JSON.stringify({ text: "señal ação 你好" })
    await expect(
      verifyWhatsappSignature({
        rawBody: encode(body),
        signatureHeader: metaSignature(body),
        appSecret: TEST_APP_SECRET,
      }),
    ).resolves.toBe(true)
  })

  test("accepts an uppercase hex digest", async () => {
    const header = `sha256=${metaSignature(coexistBody).slice(7).toUpperCase()}`
    await expect(
      verifyWhatsappSignature({
        rawBody: encode(coexistBody),
        signatureHeader: header,
        appSecret: TEST_APP_SECRET,
      }),
    ).resolves.toBe(true)
  })

  test.each([
    ["a tampered body", `${coexistBody} `, metaSignature(coexistBody)],
    ["another secret", coexistBody, metaSignature(coexistBody, "someone-else")],
    ["a missing header", coexistBody, null],
    ["a header without the sha256= prefix", coexistBody, "deadbeef"],
    ["a prefix with no digest", coexistBody, "sha256="],
  ])("rejects %s", async (_label, body, header) => {
    await expect(
      verifyWhatsappSignature({
        rawBody: encode(body),
        signatureHeader: header,
        appSecret: TEST_APP_SECRET,
      }),
    ).resolves.toBe(false)
  })

  test("rejects when no app secret is available", async () => {
    await expect(
      verifyWhatsappSignature({
        rawBody: encode(coexistBody),
        signatureHeader: metaSignature(coexistBody),
        appSecret: "",
      }),
    ).resolves.toBe(false)
  })
})

describe("webhookHandler signature enforcement", () => {
  test("enqueues a correctly signed delivery", async () => {
    const queueAdd = vi.fn()

    await expect(
      run({
        req: signedWebhookRequest(coexistBody),
        config: { clientSecret: TEST_APP_SECRET },
        queueAdd,
      }),
    ).resolves.toBe("ok")

    expect(queueAdd).toHaveBeenCalledWith(
      "coexistWhatsappBuffer",
      expect.objectContaining({ type: "coexistWhatsappBuffer" }),
    )
  })

  test("rejects a forged delivery before anything is enqueued", async () => {
    const queueAdd = vi.fn()

    await expect(
      run({
        req: signedWebhookRequest(coexistBody, "attacker-secret"),
        config: { clientSecret: TEST_APP_SECRET },
        queueAdd,
      }),
    ).rejects.toThrow("Invalid webhook signature")

    expect(queueAdd).not.toHaveBeenCalled()
  })

  test("rejects an unsigned delivery", async () => {
    const queueAdd = vi.fn()

    await expect(
      run({
        req: new Request("https://example.com/webhook", {
          method: "POST",
          body: coexistBody,
        }),
        config: { clientSecret: TEST_APP_SECRET },
        queueAdd,
      }),
    ).rejects.toThrow("Invalid webhook signature")

    expect(queueAdd).not.toHaveBeenCalled()
  })

  test("fails closed when the platform credential has no app secret", async () => {
    const queueAdd = vi.fn()

    await expect(
      run({
        req: signedWebhookRequest(coexistBody),
        config: {},
        queueAdd,
      }),
    ).rejects.toThrow("Missing app secret for webhook verification")

    expect(queueAdd).not.toHaveBeenCalled()
  })

  test("accepts and logs a legacy manual integration with no stored app secret", async () => {
    const queueAdd = vi.fn()

    await expect(
      run({
        req: new Request("https://example.com/webhook", {
          method: "POST",
          body: coexistBody,
        }),
        config: { clientSecret: "", allowUnsignedWebhook: true },
        queueAdd,
      }),
    ).resolves.toBe("ok")

    expect(queueAdd).toHaveBeenCalledWith(
      "coexistWhatsappBuffer",
      expect.anything(),
    )
    expect(mockLogger.warn).toHaveBeenCalled()
  })

  test("still verifies a manual integration once its app secret is stored", async () => {
    const queueAdd = vi.fn()

    await expect(
      run({
        req: signedWebhookRequest(coexistBody, "attacker-secret"),
        config: { clientSecret: TEST_APP_SECRET, allowUnsignedWebhook: false },
        queueAdd,
      }),
    ).rejects.toThrow("Invalid webhook signature")

    expect(queueAdd).not.toHaveBeenCalled()
  })
})
