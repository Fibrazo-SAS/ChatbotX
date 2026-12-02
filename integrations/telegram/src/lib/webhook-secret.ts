/// <reference lib="dom" />
import { timingSafeStringEqual } from "@chatbotx.io/utils/crypto"

/**
 * Header Telegram attaches to every webhook delivery when `setWebhook` was
 * called with a `secret_token`. Without it, the only thing identifying a bot's
 * webhook is the `botId` query param — which is the public prefix of the bot
 * token — so anyone could post forged updates.
 */
export const TELEGRAM_SECRET_TOKEN_HEADER = "x-telegram-bot-api-secret-token"

/**
 * 256 random bits as 64 lowercase hex chars: inside Telegram's 1–256 chars,
 * `[A-Za-z0-9_-]` limit for `secret_token`.
 */
export const generateWebhookSecretToken = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")

export const isValidWebhookSecretToken = (
  received: string | null,
  expected: string,
): boolean =>
  Boolean(received) && timingSafeStringEqual(received ?? "", expected)
