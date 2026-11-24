import {
  buildContext,
  conversationService,
  messageService,
} from "@chatbotx.io/business"
import { db } from "@chatbotx.io/database/client"
import type {
  IntegrationType,
  MessageDelivery,
  MessageDeliveryError,
  MessageDeliveryPart,
} from "@chatbotx.io/database/partials"
import { messageDeliveryErrorSchema } from "@chatbotx.io/database/partials"
import {
  createMessageRepository,
  getSafeSinceTime,
  type MessageWithAttachments,
} from "@chatbotx.io/database/repositories"
import type { MessageModel } from "@chatbotx.io/database/types"
import { emit } from "@chatbotx.io/event-bus"
import {
  type MetadataPayload,
  messageEventTypeSchema,
  UPDATE_STATUS_PAYLOAD_TYPE,
} from "@chatbotx.io/flow-config"
import { resolveWithSourceUserIdFallback, SdkException } from "@chatbotx.io/sdk"
import {
  IntegrationJobAction,
  type IntegrationJobMessageStatus,
} from "@chatbotx.io/worker-config"
import { logger } from "../../lib/logger"
import { broadcastMessageDeliveryUpdated } from "../../lib/message-delivery-realtime"
import {
  allIntegrations,
  integrationService,
} from "../../services/integrations"
import { normalizeEpochTimestamp } from "../utils/message"
import { runFlowPostback } from "./flow"

type StatusContactInboxWhere = { inboxId: string } & (
  | { sourceId: string }
  | { sourceUserId: string }
)

const DELIVERY_CORRELATION_PATTERN =
  /^cx1:([^:]{1,128}):(\d{1,16}):([^:]{1,128}):([^:]{1,64})$/

const findStatusContactInbox = (where: StatusContactInboxWhere) =>
  db.query.contactInboxModel.findFirst({
    where,
    with: {
      conversation: true,
      contact: true,
    },
  })

const findStatusContactInboxById = (inboxId: string, id: string) =>
  db.query.contactInboxModel.findFirst({
    where: { id, inboxId },
    with: {
      conversation: true,
      contact: true,
    },
  })

/**
 * Normalizes a receipt error for any channel: a fully-formed (already
 * sanitized) delivery error is preserved as-is, provider-specific shapes are
 * mapped, and a bare string keeps its original text. No code catalog gate —
 * an unlisted code must stay visible.
 */
const toReceiptError = (
  error: unknown,
  channel: string,
): MessageDeliveryError | undefined => {
  if (typeof error === "string") {
    const message = error.trim()
    return message
      ? { source: "provider", provider: channel, message }
      : undefined
  }
  const parsed = messageDeliveryErrorSchema.safeParse(error)
  if (parsed.success && parsed.data.provider === channel) {
    return parsed.data
  }
  if (!error || typeof error !== "object") {
    return
  }
  const providerError = error as {
    code?: string | number
    title?: string
    message?: string
    error_data?: { details?: string }
  }
  const details = {
    ...(providerError.title ? { title: providerError.title } : {}),
    ...(providerError.error_data?.details
      ? { userMessage: providerError.error_data.details }
      : {}),
  }
  return {
    source: "provider",
    provider: channel,
    ...(providerError.code === undefined ? {} : { code: providerError.code }),
    message:
      providerError.message ||
      providerError.title ||
      `${channel} reported a delivery failure`,
    ...(Object.keys(details).length > 0 ? { details } : {}),
  }
}

/**
 * Resolves the ContactInbox a delivery/read status belongs to. The status
 * payload's recipient identity is a phone number for classic sends, or a
 * channel-scoped user id (e.g. a WhatsApp BSUID) for scoped-id sends — the
 * shared fallback contract probes both in the same order as inbound matching.
 */
const resolveStatusContactInbox = async (
  inboxId: string,
  recipientIdentity: string,
) => {
  // A status with no recipient identity at all must never resolve: querying
  // sourceId="" could attach the status (read receipts, delivered postbacks)
  // to an anomalous empty-keyed row belonging to a different contact.
  if (!recipientIdentity) {
    return
  }
  return await resolveWithSourceUserIdFallback(
    { sourceId: recipientIdentity, sourceUserId: recipientIdentity },
    (where) => findStatusContactInbox({ inboxId, ...where }),
  )
}

export const handleMessageStatus = async (
  job: IntegrationJobMessageStatus["data"],
) => {
  const { integrationType, integrationIdentifier, payload } = job

  const dbIntegration =
    await integrationService.identifyInboxAndIntegrationAuthFromIdentifier(
      integrationType as IntegrationType,
      integrationIdentifier,
    )
  const { inbox, integrationRow } = dbIntegration
  const integration = allIntegrations[integrationType]
  if (!integration) {
    throw new SdkException(
      `No integration registered for channel: ${integrationType}`,
    )
  }

  const ctx = await buildContext({
    workspaceId: inbox.workspaceId,
    integrationType,
    integration: integrationRow,
  })

  const parsedMessage = await integration.runChannelHandler(
    "message",
    "handleMessageStatus",
    {
      ctx,
      data: job,
    },
  )

  if (!parsedMessage) {
    throw new SdkException("Unable to parse received message")
  }

  const { contact } = parsedMessage

  const eventStatus = String(payload.status).toLowerCase()

  const callbackCorrelation = parseDeliveryCorrelation(payload.callbackData)

  try {
    const messageRepository = await createMessageRepository()
    let message: MessageWithAttachments | MessageModel | null = null
    let contactInbox: Awaited<ReturnType<typeof resolveStatusContactInbox>>

    if (callbackCorrelation) {
      // Universal attribution: every channel's send path stamps the same
      // message/attempt/part correlation, so a receipt resolves without
      // trusting a channel-specific recipient identity.
      const candidate = await messageRepository.findById({
        id: callbackCorrelation.messageId,
        createdAt: new Date(callbackCorrelation.createdAt),
        workspaceId: inbox.workspaceId,
      })
      const candidateDelivery = candidate?.contentAttributes?.delivery
      const candidatePart = candidateDelivery?.parts.find(
        (part) => part.id === callbackCorrelation.partId,
      )
      const candidateInbox = candidate?.contactInboxId
        ? await findStatusContactInboxById(inbox.id, candidate.contactInboxId)
        : undefined
      if (
        candidate &&
        candidateInbox?.conversation &&
        candidate.messageType === "outgoing" &&
        candidate.conversationId === candidateInbox.conversation.id &&
        candidateDelivery?.channel === inbox.channel &&
        candidateDelivery.attemptId === callbackCorrelation.attemptId &&
        candidatePart &&
        (!candidatePart.providerMessageId ||
          candidatePart.providerMessageId === payload.messageId)
      ) {
        message = candidate
        contactInbox = candidateInbox
      }
    } else {
      contactInbox = await resolveStatusContactInbox(inbox.id, contact.sourceId)
      if (contactInbox?.conversation) {
        message = await messageRepository.findBySourceId(
          payload.messageId,
          contactInbox.conversation.id,
          inbox.workspaceId,
          getSafeSinceTime(
            contactInbox.lastMessageAt,
            365 * 24 * 60 * 60 * 1000,
          ),
        )
      }
    }

    if (!contactInbox?.conversation) {
      throw new SdkException("Unable to find conversation")
    }

    const seenAt =
      eventStatus === "read"
        ? (normalizeEpochTimestamp(payload.timestamp) ?? new Date())
        : new Date()

    const eventLog = {
      context: {
        workspaceId: inbox.workspaceId,
        contactId: contactInbox.contact.id,
        conversationId: contactInbox.conversation.id,
        channel: inbox.channel,
        contactInboxId: contactInbox.id,
      },
      action: {
        messageId: message?.id,
        flowId: message?.contentAttributes?.flowId as string | undefined,
        flowVersionId: message?.contentAttributes?.flowVersionId as
          | string
          | undefined,
      },
      occurredAt: seenAt,
      nodeId: (message?.contentAttributes?.nodeId ?? "") as string,
      metadata: {
        type: UPDATE_STATUS_PAYLOAD_TYPE,
      } as MetadataPayload,
      errorData: {},
    }

    if (message?.contentAttributes?.metadata) {
      eventLog.metadata = message.contentAttributes.metadata as MetadataPayload
    }

    if (eventStatus === "delivered") {
      await emit(messageEventTypeSchema.enum["message:delivered"], eventLog)

      emit(messageEventTypeSchema.enum["message:received"], {
        workspaceId: inbox.workspaceId,
        contactId: contactInbox.contactId,
        contactInboxId: contactInbox.id,
        channel: inbox.channel,
        inboxId: inbox.id,
        occurredAt: message?.createdAt ?? new Date(),
        sourceId: message?.sourceId ?? undefined,
      })
    }

    if (eventStatus === "read") {
      await conversationService.markReadByContact({
        workspaceId: contactInbox.conversation.workspaceId,
        conversationId: contactInbox.conversation.id,
        contactInboxId: contactInbox.id,
        contactId: contactInbox.contactId,
        seenAt,
      })

      await emit(messageEventTypeSchema.enum["message:seen"], eventLog)
    }

    if (eventStatus === "failed") {
      eventLog.errorData = payload.error ?? {}
      await emit(messageEventTypeSchema.enum["message:failed"], {
        ...eventLog,
        // The provider has already decided: an async delivery status is the
        // final word on a send that left this worker long ago, so nothing will
        // re-attempt it whatever the error body claims about retryability.
        willRetry: false,
      })
    }

    const delivery = message?.contentAttributes?.delivery
    if (
      message?.id &&
      delivery &&
      delivery.channel === inbox.channel &&
      ["sent", "delivered", "read", "failed"].includes(eventStatus)
    ) {
      const observedAt = seenAt.toISOString()
      const receiptError = toReceiptError(payload.error, inbox.channel)
      let incomingPartStatus: MessageDeliveryPart["status"]
      if (eventStatus === "read") {
        incomingPartStatus = "read"
      } else if (eventStatus === "delivered") {
        incomingPartStatus = "delivered"
      } else if (eventStatus === "failed") {
        incomingPartStatus = "failed"
      } else {
        incomingPartStatus = "accepted"
      }
      const existingPart =
        (callbackCorrelation
          ? delivery.parts.find(
              (part) => part.id === callbackCorrelation.partId,
            )
          : undefined) ??
        delivery.parts.find(
          (part) => part.providerMessageId === payload.messageId,
        ) ??
        (delivery.parts.length === 0
          ? {
              id: "part-1",
              providerMessageId: payload.messageId,
              status: "accepted" as const,
            }
          : undefined)

      if (existingPart) {
        const nextPartStatus = shouldAdvancePartStatus(
          existingPart.status,
          incomingPartStatus,
        )
          ? incomingPartStatus
          : existingPart.status
        const updatedPart: MessageDeliveryPart = {
          ...existingPart,
          providerMessageId: payload.messageId,
          status: nextPartStatus,
          updatedAt: observedAt,
          ...(nextPartStatus === "failed" && receiptError
            ? { error: receiptError }
            : {}),
        }
        const didChange =
          updatedPart.status !== existingPart.status ||
          updatedPart.providerMessageId !== existingPart.providerMessageId ||
          (updatedPart.status === "failed" &&
            JSON.stringify(updatedPart.error) !==
              JSON.stringify(existingPart.error))
        if (didChange) {
          const parts = [
            ...delivery.parts.filter((part) => part.id !== existingPart.id),
            updatedPart,
          ]
          const nextStatus = aggregateDeliveryStatus(parts, delivery.status)
          const nextDelivery: MessageDelivery = {
            ...delivery,
            revision: delivery.revision + 1,
            status: nextStatus,
            parts,
            updatedAt: observedAt,
            ...(nextStatus === "failed" && receiptError
              ? { error: receiptError }
              : {}),
          }
          const updated = await messageService.tryUpdateDelivery({
            contactInboxId: contactInbox.id,
            conversationId: contactInbox.conversation.id,
            createdAt: message.createdAt,
            delivery: nextDelivery,
            expected: {
              attemptId: delivery.attemptId,
              revision: delivery.revision,
            },
            id: message.id,
            workspaceId: inbox.workspaceId,
          })
          if (updated) {
            await broadcastMessageDeliveryUpdated({
              workspaceId: inbox.workspaceId,
              messageId: message.id,
              conversationId: contactInbox.conversation.id,
              inboxId: inbox.id,
              delivery: nextDelivery,
            })
          }
        }
      }
    }

    if (!message || (eventStatus !== "delivered" && eventStatus !== "failed")) {
      return
    }

    const contentAttributes = message.contentAttributes as {
      type?: string
      payload?: {
        buttons?: Array<{
          id: string
          label: string
          postback?: string
        }>
      }
      [key: string]: unknown
    }

    if (contentAttributes?.type !== "whatsapp_template") {
      return
    }

    const buttons = contentAttributes.payload?.buttons
    if (!(buttons && Array.isArray(buttons))) {
      return
    }

    const buttonLabel = eventStatus === "delivered" ? "Delivered" : "Failed"
    const button = buttons.find((b) => b.label === buttonLabel)
    if (!button?.postback) {
      return
    }

    await runFlowPostback({
      conversationId: message.conversationId,
      action: button.postback,
      ref: null,
      contactInboxId: contactInbox.id,
      webhookType: IntegrationJobAction.messageStatus,
    })
  } catch (error) {
    logger.error(
      error,
      `Error handling message status for messageId: ${payload.messageId}`,
    )
    throw error
  }
}

const parseDeliveryCorrelation = (
  value: unknown,
):
  | {
      messageId: string
      createdAt: number
      attemptId: string
      partId: string
    }
  | undefined => {
  if (typeof value !== "string" || value.length > 512) {
    return
  }
  const match = DELIVERY_CORRELATION_PATTERN.exec(value)
  if (!match) {
    return
  }
  const createdAt = Number(match[2])
  if (!Number.isSafeInteger(createdAt) || createdAt <= 0) {
    return
  }
  return {
    messageId: match[1] as string,
    createdAt,
    attemptId: match[3] as string,
    partId: match[4] as string,
  }
}

const partStatusRank: Record<MessageDeliveryPart["status"], number> = {
  not_dispatched: 0,
  sending: 1,
  unknown: 1,
  accepted: 2,
  failed: 2,
  delivered: 3,
  read: 4,
}

const shouldAdvancePartStatus = (
  current: MessageDeliveryPart["status"],
  incoming: MessageDeliveryPart["status"],
) => partStatusRank[incoming] >= partStatusRank[current]

const aggregateDeliveryStatus = (
  parts: MessageDeliveryPart[],
  current: MessageDelivery["status"],
): MessageDelivery["status"] => {
  if (parts.some((part) => part.status === "failed")) {
    return "failed"
  }
  if (parts.length > 0 && parts.every((part) => part.status === "read")) {
    return "read"
  }
  if (
    parts.length > 0 &&
    parts.every((part) => part.status === "delivered" || part.status === "read")
  ) {
    return "delivered"
  }
  if (
    parts.length > 0 &&
    parts.every((part) =>
      ["accepted", "delivered", "read"].includes(part.status),
    )
  ) {
    return "sent"
  }
  if (parts.some((part) => part.status === "unknown")) {
    return "unknown"
  }
  return current
}
