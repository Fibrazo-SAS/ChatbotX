import type {
  MessageDelivery,
  MessageDeliveryError,
} from "@chatbotx.io/database/partials"
import {
  type RealtimeEventMessageDeliveryUpdated,
  RealtimeEventType,
} from "@chatbotx.io/partysocket-config"
import { ChatJobAction, chatQueue } from "@chatbotx.io/worker-config"
import { logger } from "./logger"

const UNSAFE_DETAIL_KEY =
  /(token|secret|password|authorization|credential|url|phone|email)/i

const projectError = (
  error: MessageDeliveryError | undefined,
): RealtimeEventMessageDeliveryUpdated["data"]["delivery"]["error"] => {
  if (!error) {
    return
  }

  const details: Record<string, string | number | boolean | null> = {}
  for (const [key, value] of Object.entries(error.details ?? {})) {
    if (
      Object.keys(details).length >= 12 ||
      UNSAFE_DETAIL_KEY.test(key) ||
      !(
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean" ||
        value === null
      )
    ) {
      continue
    }
    details[key.slice(0, 64)] =
      typeof value === "string" ? value.slice(0, 1000) : value
  }

  return {
    source: error.source,
    provider: error.provider,
    ...(error.code === undefined ? {} : { code: error.code }),
    ...(error.subcode === undefined ? {} : { subcode: error.subcode }),
    ...(error.httpStatus === undefined ? {} : { httpStatus: error.httpStatus }),
    message: error.message.slice(0, 4000),
    ...(Object.keys(details).length > 0 ? { details } : {}),
  }
}

const toRealtimeDelivery = (
  delivery: MessageDelivery,
): RealtimeEventMessageDeliveryUpdated["data"]["delivery"] => ({
  version: delivery.version,
  channel: delivery.channel,
  attemptId: delivery.attemptId,
  revision: delivery.revision,
  status: delivery.status,
  parts: delivery.parts.map((part) => ({
    id: part.id,
    status: part.status,
    ...(part.providerMessageId
      ? { providerMessageId: part.providerMessageId }
      : {}),
    ...(part.updatedAt ? { updatedAt: part.updatedAt } : {}),
    ...(part.error ? { error: projectError(part.error) } : {}),
  })),
  updatedAt: delivery.updatedAt,
  ...(delivery.error ? { error: projectError(delivery.error) } : {}),
})

export async function broadcastMessageDeliveryUpdated(input: {
  workspaceId: string
  messageId: string
  conversationId: string
  inboxId: string
  delivery: MessageDelivery
}) {
  const { workspaceId, messageId, conversationId, inboxId, delivery } = input
  const event: RealtimeEventMessageDeliveryUpdated = {
    eventType: RealtimeEventType.messageDeliveryUpdated,
    data: {
      messageId,
      conversationId,
      inboxId,
      attemptId: delivery.attemptId,
      revision: delivery.revision,
      delivery: toRealtimeDelivery(delivery),
    },
  }

  try {
    await chatQueue.add(ChatJobAction.broadcastEvent, {
      type: ChatJobAction.broadcastEvent,
      data: { workspaceId, event },
    })
  } catch (error) {
    // Provider sends and receipt persistence have already succeeded; a realtime
    // outage must not turn either into a retryable job failure.
    logger.warn(
      { err: error, workspaceId, messageId },
      "Failed to enqueue realtime message delivery update",
    )
  }
}
