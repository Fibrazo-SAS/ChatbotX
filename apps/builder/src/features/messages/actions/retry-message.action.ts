"use server"

import {
  contactInboxService,
  conversationService,
  inboxService,
  messageService,
} from "@chatbotx.io/business"
import { ChatbotXException } from "@chatbotx.io/business/errors"
import type { MessageDelivery } from "@chatbotx.io/database/partials"
import type { MessageWithAttachments } from "@chatbotx.io/database/repositories"
import { createId, zodBigintAsString } from "@chatbotx.io/utils"
import {
  ChatJobAction,
  type ChatJobSendChannelMessage,
  chatQueue,
} from "@chatbotx.io/worker-config"
import { z } from "zod"
import { workspaceActionClient } from "@/lib/safe-action"
import { assertAdvisorCanSend } from "../utils/assignment-guard"
import { isMessagingWindowExpired } from "../utils/messaging-window"

const retryMessageRequest = z.object({
  id: z.string().min(1),
  createdAt: z.coerce.date(),
})

type RetryMessageProps = {
  workspaceId: string
  userId: string
  parsedInput: z.infer<typeof retryMessageRequest>
}

type DeliveryRecord = MessageDelivery & {
  error?: MessageDelivery["error"] & { retryable?: boolean }
}

const getDelivery = (
  contentAttributes: unknown,
): MessageDelivery | undefined => {
  if (!contentAttributes || typeof contentAttributes !== "object") {
    return
  }
  const delivery = (contentAttributes as Record<string, unknown>).delivery
  if (!delivery || typeof delivery !== "object") {
    return
  }
  return delivery as MessageDelivery
}

const isExplicitlyNonRetryable = (delivery: DeliveryRecord): boolean =>
  delivery.error?.retryable === false ||
  delivery.error?.details?.retryable === false ||
  delivery.error?.details?.isRetryable === false ||
  delivery.error?.code === 130_403 ||
  delivery.error?.code === "130403"

const getRetryableParts = (delivery: MessageDelivery) =>
  delivery.parts.filter(
    (part) => part.status === "failed" || part.status === "not_dispatched",
  )

const toQueuedRetry = (
  delivery: MessageDelivery,
  attemptId: string,
  now: Date,
): MessageDelivery => ({
  ...delivery,
  attemptId,
  revision: delivery.revision + 1,
  status: "queued",
  parts: delivery.parts.map((part) =>
    part.status === "failed"
      ? {
          id: part.id,
          status: "not_dispatched",
          ...(part.providerMessageId
            ? { providerMessageId: part.providerMessageId }
            : {}),
        }
      : part,
  ),
  updatedAt: now.toISOString(),
})

const hasActivePart = (delivery: MessageDelivery): boolean =>
  delivery.parts.some((part) => part.status === "sending")

const queueRetryAttempt = async (
  message: MessageWithAttachments | null,
  conversation: NonNullable<
    Awaited<ReturnType<typeof conversationService.findBy>>
  >,
  contactInbox: NonNullable<
    Awaited<ReturnType<typeof contactInboxService.findBy>>
  >,
  attemptId: string,
) => {
  if (!message) {
    throw new ChatbotXException("Message not found")
  }
  const job: ChatJobSendChannelMessage = {
    type: ChatJobAction.sendChannelMessage,
    data: {
      conversation,
      contactInbox,
      message,
      sendFrom: "inbox",
    },
  }

  // BullMQ deduplicates jobs with the same custom ID. This also makes a later
  // click recover an attempt whose database claim succeeded but whose queue
  // enqueue did not.
  const jobId = `retry-${message.id}-${message.createdAt.getTime()}-${attemptId}`
  await chatQueue.add(ChatJobAction.sendChannelMessage, job, { jobId })
}

export const retryMessage = async ({
  workspaceId,
  userId,
  parsedInput,
}: RetryMessageProps) => {
  const message = await messageService.findByIdWithAttachments({
    id: parsedInput.id,
    createdAt: parsedInput.createdAt,
    workspaceId,
  })
  if (!message) {
    throw new ChatbotXException("Message not found")
  }
  if (
    message.workspaceId !== workspaceId ||
    message.messageType !== "outgoing" ||
    message.type === "comment" ||
    !message.contactInboxId
  ) {
    throw new ChatbotXException("Message is not eligible for retry")
  }

  const conversation = await conversationService.findBy({
    where: { id: message.conversationId, workspaceId },
  })
  const contactInbox = await contactInboxService.findBy({
    where: { id: message.contactInboxId },
  })
  if (
    !(conversation && contactInbox) ||
    conversation.id !== message.conversationId ||
    conversation.workspaceId !== workspaceId ||
    conversation.contactId !== contactInbox.contactId
  ) {
    throw new ChatbotXException("Message is not eligible for retry")
  }
  assertAdvisorCanSend({
    assignedUserId: conversation.assignedUserId,
    currentUserId: userId,
  })

  const inbox = await inboxService.find({
    where: { id: contactInbox.inboxId, workspaceId },
  })
  if (!inbox || contactInbox.channel !== inbox.channel) {
    throw new ChatbotXException("Message inbox not found")
  }

  if (
    inbox.channel === "whatsapp" &&
    isMessagingWindowExpired({
      channel: inbox.channel,
      lastIncomingMessageAt: contactInbox.lastIncomingMessageAt,
    })
  ) {
    throw new ChatbotXException(
      "WhatsApp messaging window is closed",
      "messagingWindowClosed",
      403,
    )
  }

  if (!message.text?.trim() && message.attachments.length === 0) {
    throw new ChatbotXException("Message content is not available for retry")
  }

  const delivery = getDelivery(message.contentAttributes)
  if (!delivery || delivery.channel !== inbox.channel) {
    throw new ChatbotXException("Message is not eligible for retry")
  }

  const retryableParts = getRetryableParts(delivery)
  const canRecoverQueuedAttempt =
    delivery.status === "queued" &&
    retryableParts.length > 0 &&
    !hasActivePart(delivery)
  if (
    !canRecoverQueuedAttempt &&
    (delivery.status === "sending" ||
      !["failed", "unknown"].includes(delivery.status) ||
      retryableParts.length === 0 ||
      hasActivePart(delivery) ||
      isExplicitlyNonRetryable(delivery as DeliveryRecord))
  ) {
    throw new ChatbotXException("Message is not eligible for retry")
  }

  let claimedMessage = message
  let attemptId = delivery.attemptId
  if (!canRecoverQueuedAttempt) {
    attemptId = createId()
    const nextDelivery = toQueuedRetry(delivery, attemptId, new Date())
    const claim = await messageService.tryUpdateDelivery({
      contactInboxId: contactInbox.id,
      conversationId: conversation.id,
      createdAt: message.createdAt,
      delivery: nextDelivery,
      expected: {
        attemptId: delivery.attemptId,
        revision: delivery.revision,
      },
      id: message.id,
      workspaceId,
    })

    if (claim) {
      claimedMessage = {
        ...message,
        contentAttributes: {
          ...(message.contentAttributes ?? {}),
          delivery: nextDelivery,
        },
      }
    } else {
      // Another click may have won the claim. Re-read and recover only its
      // queued attempt; never create a second active attempt.
      const current = await messageService.findByIdWithAttachments({
        id: message.id,
        createdAt: message.createdAt,
        workspaceId,
      })
      const currentDelivery = getDelivery(current?.contentAttributes)
      if (
        !(current && currentDelivery) ||
        currentDelivery.status !== "queued" ||
        getRetryableParts(currentDelivery).length === 0 ||
        hasActivePart(currentDelivery)
      ) {
        throw new ChatbotXException("Message retry is already in progress")
      }
      claimedMessage = current
      attemptId = currentDelivery.attemptId
    }
  }

  await queueRetryAttempt(claimedMessage, conversation, contactInbox, attemptId)
  return { attemptId, queued: true }
}

export const retryMessageAction = workspaceActionClient
  .bindArgsSchemas([zodBigintAsString()])
  .inputSchema(retryMessageRequest)
  .action(async ({ ctx, parsedInput }) =>
    retryMessage({
      workspaceId: ctx.workspace.id,
      userId: ctx.user.id,
      parsedInput,
    }),
  )
