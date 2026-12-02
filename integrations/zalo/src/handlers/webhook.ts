import {
  type ContextQueue,
  type HandleRequestProps,
  SdkException,
} from "@chatbotx.io/sdk"
import { logger } from "../lib/logger"
import { sha256Hex, timingSafeStringEqual } from "../lib/webhook"
import type { ZaloConfig } from "../schema/definition"
import {
  TAG_EVENT_NAMES,
  type ZaloWebhookEvent,
  zaloWebhookEventSchema,
} from "../schema/webhook"

const TAG_EVENT_NAME_SET = new Set<string>(TAG_EVENT_NAMES)

const statusMessageIds = (event: ZaloWebhookEvent): string[] => {
  const ids = (event.message?.msg_ids ?? []).filter(
    (id): id is string => typeof id === "string" && id.length > 0,
  )
  if (ids.length > 0) {
    return ids
  }
  return event.message?.msg_id ? [event.message.msg_id] : []
}

/**
 * Routes a per-message delivery/read receipt into the shared status pipeline.
 * Zalo sends receipt events with `sender` = Official Account and `recipient` =
 * follower, the reverse of `user_send_*` events.
 */
const enqueueZaloStatus = async (
  queue: ContextQueue,
  event: ZaloWebhookEvent,
  status: "delivered" | "read",
) => {
  const messageIds = statusMessageIds(event)
  const customerId = event.recipient?.id
  const oaId = event.sender?.id
  if (messageIds.length === 0 || !(customerId && oaId)) {
    return
  }
  for (const messageId of messageIds) {
    await queue.add("messageStatus", {
      type: "messageStatus",
      data: {
        integrationType: "zalo",
        integrationIdentifier: oaId,
        payload: {
          messageId,
          status,
          timestamp: event.timestamp ?? new Date().toISOString(),
          customerId,
        },
      },
    })
  }
}

const SIGNATURE_HEADER = "X-ZEvent-Signature"
const SIGNATURE_PREFIX = "mac="

/**
 * Zalo signs each delivery as `mac=` + sha256(appId + body + timestamp +
 * OA Secret Key). The body must be the raw text as received: the earlier
 * (disabled) check re-serialised the parsed payload, which changes the bytes,
 * and keyed it with our own `verifyToken` instead of the OA Secret Key.
 *
 * Without an OA Secret Key configured there is nothing to verify against, so
 * the event is accepted and logged — the same transition rule as the other
 * channels. Once the key is set, unsigned or mis-signed events are rejected
 * before anything (tag events included) is enqueued.
 */
const assertWebhookSignature = async (input: {
  req: Request
  rawBody: string
  webhookData: ZaloWebhookEvent
  config: ZaloConfig
}): Promise<void> => {
  const { req, rawBody, webhookData, config } = input
  const oaSecretKey = config.oaSecretKey
  if (!oaSecretKey) {
    logger.warn(
      "Zalo webhook accepted without signature check: no OA Secret Key configured",
    )
    return
  }

  const header = req.headers.get(SIGNATURE_HEADER) ?? ""
  const received = (
    header.startsWith(SIGNATURE_PREFIX)
      ? header.slice(SIGNATURE_PREFIX.length)
      : header
  ).toLowerCase()
  const expected = await sha256Hex(
    `${config.clientId}${rawBody}${webhookData.timestamp ?? ""}${oaSecretKey}`,
  )

  if (!(received && timingSafeStringEqual(received, expected))) {
    throw new SdkException("Invalid webhook signature")
  }
}

const handleWebhookEvent = async (
  req: Request,
  config: ZaloConfig,
  queue: ContextQueue,
): Promise<void> => {
  try {
    const rawBody = await req.text()
    if (!rawBody) {
      throw new SdkException("Empty webhook payload")
    }

    const webhookData = zaloWebhookEventSchema.parse(JSON.parse(rawBody))
    await assertWebhookSignature({ req, rawBody, webhookData, config })

    // Tag events carry oa_id + tag (no sender/recipient). Route them before
    // the message-event handling below.
    if (TAG_EVENT_NAME_SET.has(webhookData.event_name) && webhookData.oa_id) {
      await queue.add("channelLabelChange", {
        type: "channelLabelChange",
        data: {
          integrationType: "zalo",
          integrationIdentifier: webhookData.oa_id,
          payload: webhookData,
        },
      })
      return
    }

    if (webhookData.app_id !== config.clientId) {
      throw new SdkException("Invalid app_id in webhook payload")
    }

    // Message events always carry sender/recipient.
    if (!(webhookData.sender && webhookData.recipient)) {
      throw new SdkException("Missing sender/recipient in message event")
    }

    // Delivery/read receipts carry only the provider msg ids — no text or
    // attachments — so they must never reach `incomingMessage`. Every id is
    // reported to the shared per-message delivery pipeline instead.
    if (webhookData.event_name === "user_received_message") {
      await enqueueZaloStatus(queue, webhookData, "delivered")
      return
    }

    if (webhookData.event_name === "user_seen_message") {
      await queue.add("contactMarkAsRead", {
        type: "contactMarkAsRead",
        data: {
          integrationType: "zalo",
          integrationIdentifier: webhookData.recipient.id,
          sourceConversationId: webhookData.sender.id,
          payload: webhookData,
        },
      })
      await enqueueZaloStatus(queue, webhookData, "read")
    } else {
      const integrationIdentifier = webhookData.event_name.includes("user_send")
        ? webhookData.recipient.id
        : webhookData.sender.id

      await queue.add("incomingMessage", {
        type: "incomingMessage",
        data: {
          integrationType: "zalo",
          integrationIdentifier,
          payload: webhookData,
        },
      })
    }
  } catch (error) {
    const errorMessage =
      error instanceof Error
        ? error.message
        : "Unknown error processing webhook"

    throw new SdkException(`Failed to process webhook event: ${errorMessage}`)
  }
}

export const webhookHandler = async ({
  config,
  req,
  queue,
}: HandleRequestProps<ZaloConfig>): Promise<string> => {
  try {
    if (req.method === "POST") {
      await handleWebhookEvent(req, config, queue as ContextQueue)

      return "ok"
    }

    throw new SdkException(`Unsupported HTTP method: ${req.method}`)
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : "Unknown webhook error"

    throw new SdkException(`Webhook processing failed: ${errorMessage}`)
  }
}
