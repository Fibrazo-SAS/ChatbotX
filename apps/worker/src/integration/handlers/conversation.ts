import {
  contactInboxService,
  conversationService,
  messageService,
} from "@chatbotx.io/business"
import type {
  ChannelType,
  IntegrationType,
} from "@chatbotx.io/database/partials"
import { messageDeliverySchema } from "@chatbotx.io/database/partials"
import { createMessageRepository } from "@chatbotx.io/database/repositories"
import { emit } from "@chatbotx.io/event-bus"
import { messageEventTypeSchema } from "@chatbotx.io/flow-config"
import type {
  IntegrationJobAgentMarkAsRead,
  IntegrationJobContactMarkAsRead,
} from "@chatbotx.io/worker-config"
import { integrationQueue } from "@chatbotx.io/worker-config"
import { logger } from "../../lib/logger"
import { broadcastMessageDeliveryUpdated } from "../../lib/message-delivery-realtime"
import { integrationService } from "../../services/integrations"
import { normalizeEpochTimestamp } from "../utils/message"

export const contactMarkAsRead = async (
  props: IntegrationJobContactMarkAsRead["data"],
) => {
  const { sourceConversationId, integrationType, integrationIdentifier } = props

  const dbIntegration =
    await integrationService.identifyInboxAndIntegrationAuthFromIdentifier(
      integrationType as IntegrationType,
      integrationIdentifier,
    )
  const { inbox } = dbIntegration

  const mid =
    integrationType === "instagram" ? parseInstagramReadMid(props) : undefined
  if (mid && !props.instagramReceiptOnly) {
    await integrationQueue.add(
      "contactMarkAsRead",
      {
        type: "contactMarkAsRead",
        data: { ...props, instagramReceiptOnly: true },
      },
      {
        attempts: 10,
        backoff: { type: "exponential", delay: 5000 },
        removeOnFail: false,
      },
    )
  }

  const contactInbox = await contactInboxService.findByUncached({
    where: {
      sourceId: sourceConversationId,
      channel: integrationType,
      inboxId: inbox.id,
    },
  })
  if (!contactInbox) {
    if (props.instagramReceiptOnly) {
      throw new Error("Instagram receipt contact inbox is not available")
    }
    logger.warn(
      { integrationType, integrationIdentifier, sourceConversationId },
      "contactMarkAsRead: no contact inbox for this source id, skipping",
    )
    return
  }

  const conversation = await conversationService.findDMByContact({
    workspaceId: inbox.workspaceId,
    contactId: contactInbox.contactId,
    channel: contactInbox.channel as ChannelType,
  })
  if (!conversation) {
    if (props.instagramReceiptOnly) {
      throw new Error("Instagram receipt conversation is not available")
    }
    logger.warn(
      {
        integrationType,
        integrationIdentifier,
        sourceConversationId,
        contactInboxId: contactInbox.id,
        contactId: contactInbox.contactId,
      },
      "contactMarkAsRead: no DM conversation for contact inbox, skipping",
    )
    return
  }

  if (props.instagramReceiptOnly) {
    if (
      mid &&
      inbox.channel === "instagram" &&
      contactInbox.channel === "instagram" &&
      conversation.workspaceId === inbox.workspaceId
    ) {
      await markInstagramMessageRead({
        workspaceId: inbox.workspaceId,
        conversationId: conversation.id,
        contactInboxId: contactInbox.id,
        inboxId: inbox.id,
        mid,
      })
    }
    return
  }

  const seenAt = parseReadTimestamp(props.payload) ?? new Date()

  await conversationService.markReadByContact({
    workspaceId: conversation.workspaceId,
    conversationId: conversation.id,
    contactInboxId: contactInbox.id,
    contactId: contactInbox.contactId,
    seenAt,
  })

  await emit(messageEventTypeSchema.enum["message:seen"], {
    context: {
      workspaceId: conversation.workspaceId,
      contactId: contactInbox.contactId,
      conversationId: conversation.id,
      contactInboxId: contactInbox.id,
      channel: integrationType,
    },
    action: {},
    occurredAt: seenAt,
  })
}

function parseInstagramReadMid(
  props: IntegrationJobContactMarkAsRead["data"],
): string | undefined {
  const payload = props.payload as {
    object?: unknown
    entry?: {
      id?: unknown
      messaging?: {
        sender?: { id?: unknown }
        read?: { mid?: unknown }
      }[]
    }[]
  } | null
  const entry = payload?.entry?.[0]
  const event = entry?.messaging?.[0]
  if (
    payload?.object !== "instagram" ||
    !Array.isArray(payload.entry) ||
    payload.entry.length !== 1 ||
    !Array.isArray(entry?.messaging) ||
    entry.messaging.length !== 1 ||
    !props.integrationIdentifier ||
    !props.sourceConversationId ||
    entry?.id !== props.integrationIdentifier ||
    event?.sender?.id !== props.sourceConversationId ||
    typeof event.read?.mid !== "string" ||
    !event.read.mid.trim()
  ) {
    return
  }
  return event.read.mid
}

async function markInstagramMessageRead(input: {
  workspaceId: string
  conversationId: string
  contactInboxId: string
  inboxId: string
  mid: string
}): Promise<void> {
  const repo = await createMessageRepository()
  const matches = await repo.findByDeliveryProviderId({
    workspaceId: input.workspaceId,
    conversationId: input.conversationId,
    contactInboxId: input.contactInboxId,
    channel: "instagram",
    providerMessageId: input.mid,
  })
  if (matches.length !== 1) {
    throw new Error("Instagram read receipt has no unique delivery match")
  }
  const message = matches[0]
  if (!message) {
    throw new Error("Instagram read receipt has no delivery match")
  }
  const parsed = messageDeliverySchema.safeParse(
    message.contentAttributes?.delivery,
  )
  if (
    !(
      parsed.success &&
      ["sent", "delivered", "read"].includes(parsed.data.status)
    )
  ) {
    throw new Error("Instagram delivery is not yet complete")
  }
  const delivery = parsed.data
  const parts = delivery.parts.filter(
    (part) => part.providerMessageId === input.mid,
  )
  if (parts.length !== 1 || parts[0]?.attemptId !== delivery.attemptId) {
    throw new Error("Instagram receipt does not identify the current attempt")
  }
  if (parts[0].status === "read") {
    return
  }
  if (!["accepted", "delivered"].includes(parts[0].status)) {
    throw new Error("Instagram part is not yet accepted")
  }
  const updatedAt = new Date().toISOString()
  const nextParts = delivery.parts.map((part) =>
    part.id === parts[0]?.id
      ? { ...part, status: "read" as const, updatedAt }
      : part,
  )
  let status: "sent" | "delivered" | "read" = "sent"
  if (nextParts.every((part) => part.status === "read")) {
    status = "read"
  } else if (
    nextParts.every((part) => ["read", "delivered"].includes(part.status))
  ) {
    status = "delivered"
  }
  const next = {
    ...delivery,
    revision: delivery.revision + 1,
    parts: nextParts,
    status,
    updatedAt,
  }
  const updated = await messageService.tryUpdateDelivery({
    id: message.id,
    createdAt: message.createdAt,
    workspaceId: input.workspaceId,
    conversationId: input.conversationId,
    contactInboxId: input.contactInboxId,
    expected: { attemptId: delivery.attemptId, revision: delivery.revision },
    delivery: next,
  })
  if (!updated) {
    throw new Error("Instagram delivery changed before receipt CAS")
  }
  await broadcastMessageDeliveryUpdated({
    workspaceId: input.workspaceId,
    conversationId: input.conversationId,
    inboxId: input.inboxId,
    messageId: message.id,
    delivery: next,
  })
}

export const agentMarkAsRead = async (
  _props: IntegrationJobAgentMarkAsRead["data"],
) => {
  // TODO: Implement
}

const parseReadTimestamp = (payload: unknown): Date | null => {
  if (!(payload && typeof payload === "object")) {
    return null
  }

  const record = payload as Record<string, unknown>
  const entry = record.entry
  const firstEntry =
    Array.isArray(entry) && entry[0] && typeof entry[0] === "object"
      ? (entry[0] as Record<string, unknown>)
      : undefined
  const messaging = firstEntry?.messaging
  const messengerTimestamp =
    Array.isArray(messaging) && messaging[0] && typeof messaging[0] === "object"
      ? (messaging[0] as Record<string, unknown>).timestamp
      : undefined

  return normalizeEpochTimestamp(messengerTimestamp ?? record.timestamp)
}
