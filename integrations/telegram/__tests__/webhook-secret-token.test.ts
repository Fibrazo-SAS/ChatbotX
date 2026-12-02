import type { HandleRequestProps } from "@chatbotx.io/sdk"
import { describe, expect, test, vi } from "vitest"
import { webhookHandler } from "../src/handlers/webhook"
import {
  generateWebhookSecretToken,
  TELEGRAM_SECRET_TOKEN_HEADER,
} from "../src/lib/webhook-secret"
import type { TelegramConfig } from "../src/schema"

const SECRET = "a".repeat(64)
// Telegram setWebhook: secret_token is 1-256 chars of [A-Za-z0-9_-].
const TELEGRAM_SECRET_TOKEN_CHARSET = /^[A-Za-z0-9_-]{1,256}$/

const textUpdate = JSON.stringify({
  update_id: 1,
  message: {
    message_id: 10,
    from: { id: 100, is_bot: false, first_name: "Ada" },
    chat: { id: 100, type: "private" },
    date: 1_765_440_000,
    text: "hola",
  },
})

const run = (input: {
  config: Partial<TelegramConfig>
  headers?: Record<string, string>
  queueAdd: ReturnType<typeof vi.fn>
}) =>
  webhookHandler({
    config: { botId: "bot-1", ...input.config },
    req: new Request("https://example.com/integrations/telegram/webhook", {
      method: "POST",
      headers: input.headers,
      body: textUpdate,
    }),
    queue: { add: input.queueAdd },
  } as unknown as HandleRequestProps<TelegramConfig>)

describe("generateWebhookSecretToken", () => {
  test("produces a 64-char token inside Telegram's secret_token charset", () => {
    const token = generateWebhookSecretToken()

    expect(token).toMatch(TELEGRAM_SECRET_TOKEN_CHARSET)
    expect(token).toHaveLength(64)
  })

  test("never repeats", () => {
    expect(generateWebhookSecretToken()).not.toBe(generateWebhookSecretToken())
  })
})

describe("telegram webhookHandler secret token", () => {
  test("enqueues an update carrying the registered secret token", async () => {
    const queueAdd = vi.fn()

    await expect(
      run({
        config: { webhookSecretToken: SECRET },
        headers: { [TELEGRAM_SECRET_TOKEN_HEADER]: SECRET },
        queueAdd,
      }),
    ).resolves.toBe("ok")

    expect(queueAdd).toHaveBeenCalledWith(
      "incomingMessage",
      expect.objectContaining({
        data: expect.objectContaining({ integrationIdentifier: "bot-1" }),
      }),
    )
  })

  test.each([
    ["a wrong token", { [TELEGRAM_SECRET_TOKEN_HEADER]: "b".repeat(64) }],
    ["a missing header", undefined],
    ["an empty header", { [TELEGRAM_SECRET_TOKEN_HEADER]: "" }],
  ])("rejects %s before anything is enqueued", async (_label, headers) => {
    const queueAdd = vi.fn()

    await expect(
      run({ config: { webhookSecretToken: SECRET }, headers, queueAdd }),
    ).rejects.toThrow("Invalid webhook secret token")

    expect(queueAdd).not.toHaveBeenCalled()
  })

  test("keeps legacy bots (no registered secret) working until they are re-registered", async () => {
    const queueAdd = vi.fn()

    await expect(run({ config: {}, queueAdd })).resolves.toBe("ok")

    expect(queueAdd).toHaveBeenCalledWith("incomingMessage", expect.anything())
  })
})
