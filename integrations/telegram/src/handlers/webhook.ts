import type { HandleRequestProps } from "@chatbotx.io/sdk"
import { TelegramWebhookException } from "../exception"
import { logger } from "../lib/logger"
import {
  isValidWebhookSecretToken,
  TELEGRAM_SECRET_TOKEN_HEADER,
} from "../lib/webhook-secret"
import type { TelegramConfig } from "../schema"
import { telegramUpdateSchema } from "../schema"

/**
 * A bot connected with a `secret_token` must present it on every delivery.
 * Bots registered before secret tokens were issued have none stored; they
 * keep working (logged) until `backfill:telegram-webhook-secret` re-registers
 * them, after which this branch never runs for them again.
 */
const assertWebhookSecretToken = (req: Request, config: TelegramConfig) => {
  const expected = config.webhookSecretToken
  if (!expected) {
    logger.warn(
      { botId: config.botId },
      "Telegram webhook accepted without secret token: bot has none registered yet",
    )
    return
  }

  const received = req.headers.get(TELEGRAM_SECRET_TOKEN_HEADER)
  if (!isValidWebhookSecretToken(received, expected)) {
    throw new TelegramWebhookException("Invalid webhook secret token")
  }
}

export const webhookHandler = async (
  props: HandleRequestProps<TelegramConfig>,
): Promise<string> => {
  const { req, config, queue } = props

  assertWebhookSecretToken(req, config)

  const body = await req.text()
  if (!body) {
    throw new TelegramWebhookException("Empty webhook payload")
  }

  const update = telegramUpdateSchema.parse(JSON.parse(body))

  const integrationIdentifier = config.botId ?? ""

  if (update.callback_query) {
    const chatId = update.callback_query.message?.chat.id
    if (!chatId) {
      return "ok"
    }

    await queue?.add("incomingMessage", {
      type: "incomingMessage",
      data: {
        integrationType: "telegram",
        integrationIdentifier,
        payload: update,
      },
    })
    return "ok"
  }

  if (!update.message) {
    return "ok"
  }

  await queue?.add("incomingMessage", {
    type: "incomingMessage",
    data: {
      integrationType: "telegram",
      integrationIdentifier,
      payload: update,
    },
  })

  return "ok"
}
