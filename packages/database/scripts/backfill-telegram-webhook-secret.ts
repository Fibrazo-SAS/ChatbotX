/**
 * Re-registers every Telegram bot that has no webhook `secret_token` yet, so
 * Telegram starts sending `X-Telegram-Bot-Api-Secret-Token` and the webhook
 * route can reject forged updates for it.
 *
 * Bots connected before secret tokens existed have no
 * `auth.metadata.webhookSecretToken`; the webhook accepts them unverified
 * (logged) until this runs. The script talks to the real Telegram Bot API for
 * each bot, so run it deliberately against the intended environment.
 *
 * Usage:
 *   pnpm --filter @chatbotx.io/database backfill:telegram-webhook-secret -- --dry-run
 *   pnpm --filter @chatbotx.io/database backfill:telegram-webhook-secret
 *
 * Webhook origin: NEXT_PUBLIC_BROKER_URL, else NEXT_PUBLIC_BUILDER_URL — the
 * same host the connect action registers (`buildBrokerCallbackUrl`).
 *
 * Order per bot: Telegram first, then the DB row. If the DB write fails after
 * Telegram accepted the secret, the bot keeps working (the webhook treats a
 * bot with no stored secret as legacy), and a re-run fixes it.
 */
import { randomBytes } from "node:crypto"
import { asc, eq, gt } from "drizzle-orm"
import { db } from "../src/client"
import { integrationTelegramModel } from "../src/schema/integration-telegram"

const isDryRun = process.argv.includes("--dry-run")
const BATCH_SIZE = 200
const TELEGRAM_API_URL = "https://api.telegram.org"

type TelegramAuth = {
  authType: string
  secretText: string
  metadata?: { webhookSecretToken?: string; [key: string]: unknown }
}

const resolveOrigin = (): string => {
  const raw =
    process.env.NEXT_PUBLIC_BROKER_URL ?? process.env.NEXT_PUBLIC_BUILDER_URL
  if (!raw) {
    throw new Error(
      "Set NEXT_PUBLIC_BROKER_URL or NEXT_PUBLIC_BUILDER_URL to the webhook host",
    )
  }
  return new URL(raw).origin
}

const setWebhook = async (input: {
  botToken: string
  webhookUrl: string
  secretToken: string
}): Promise<void> => {
  const response = await fetch(
    `${TELEGRAM_API_URL}/bot${input.botToken}/setWebhook`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: input.webhookUrl,
        secret_token: input.secretToken,
      }),
    },
  )
  const body = (await response.json().catch(() => null)) as {
    ok?: boolean
    description?: string
  } | null
  if (!(response.ok && body?.ok)) {
    throw new Error(
      `setWebhook failed (${response.status}): ${body?.description ?? "no description"}`,
    )
  }
}

const main = async (): Promise<void> => {
  const origin = resolveOrigin()
  let cursor: string | null = null
  let scanned = 0
  let pending = 0
  let updated = 0
  let failed = 0

  for (;;) {
    const rows = await db
      .select({
        id: integrationTelegramModel.id,
        botId: integrationTelegramModel.botId,
        auth: integrationTelegramModel.auth,
      })
      .from(integrationTelegramModel)
      .where(
        cursor === null ? undefined : gt(integrationTelegramModel.id, cursor),
      )
      .orderBy(asc(integrationTelegramModel.id))
      .limit(BATCH_SIZE)

    if (rows.length === 0) {
      break
    }
    cursor = rows.at(-1)?.id ?? null
    scanned += rows.length

    for (const row of rows) {
      const auth = row.auth as TelegramAuth
      if (auth.metadata?.webhookSecretToken) {
        continue
      }
      pending++

      if (isDryRun) {
        console.log(
          `Would re-register bot ${row.botId} (integration ${row.id})`,
        )
        continue
      }

      const secretToken = randomBytes(32).toString("hex")
      const webhookUrl = new URL(
        `/integrations/telegram/webhook?botId=${row.botId}`,
        origin,
      ).toString()

      try {
        await setWebhook({ botToken: auth.secretText, webhookUrl, secretToken })
        await db
          .update(integrationTelegramModel)
          .set({
            auth: {
              ...auth,
              metadata: { ...auth.metadata, webhookSecretToken: secretToken },
            },
          })
          .where(eq(integrationTelegramModel.id, row.id))
        updated++
        console.log(`Re-registered bot ${row.botId} (integration ${row.id})`)
      } catch (error) {
        failed++
        // Never print the bot token: only the ids and Telegram's description.
        console.error(
          `Failed bot ${row.botId} (integration ${row.id}):`,
          error instanceof Error
            ? error.message.replace(auth.secretText, "***")
            : error,
        )
      }
    }
  }

  console.log(
    isDryRun
      ? `Dry run: ${pending} of ${scanned} Telegram bots have no webhook secret and would be re-registered.`
      : `Re-registered ${updated} of ${pending} Telegram bots without a webhook secret (${failed} failed, ${scanned} scanned).`,
  )
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Telegram webhook secret backfill failed:", error)
    process.exit(1)
  })
