import { messageService } from "@chatbotx.io/business"
import {
  type MessageDelivery,
  messageDeliverySchema,
} from "@chatbotx.io/database/partials"
import { RealtimeEventType } from "@chatbotx.io/partysocket-config"
import { ChatJobAction, chatQueue } from "@chatbotx.io/worker-config"
import { logger } from "@/lib/log"

type ReceiptInput = {
  attemptId: string
  contactInboxId: string
  conversationId: string
  createdAt: Date
  id: string
  inboxId: string
  status: "delivered" | "read"
  workspaceId: string
}

// CAS covers the attempt and revision. A receipt can race the sender or
// another receipt; never overwrite a newer attempt or emit an uncommitted state.
export async function recordWebchatReceipt(input: ReceiptInput) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const message = await messageService.findByIdWithAttachments({
      id: input.id,
      createdAt: input.createdAt,
      workspaceId: input.workspaceId,
    })
    if (
      message?.messageType !== "outgoing" ||
      message.type !== "message" ||
      message.deletedAt ||
      message.conversationId !== input.conversationId ||
      message.contactInboxId !== input.contactInboxId
    ) {
      return "unavailable" as const
    }
    const parsed = messageDeliverySchema.safeParse(
      message.contentAttributes?.delivery,
    )
    if (
      !parsed.success ||
      parsed.data.channel !== "webchat" ||
      parsed.data.attemptId !== input.attemptId
    ) {
      return "unavailable" as const
    }
    const current = parsed.data
    if (
      current.status === "read" ||
      (current.status === "delivered" && input.status === "delivered")
    ) {
      return "ok" as const
    }
    const now = new Date().toISOString()
    const delivery: MessageDelivery = {
      ...current,
      revision: current.revision + 1,
      status: input.status,
      parts: current.parts.map((part) =>
        part.attemptId === input.attemptId
          ? {
              ...part,
              status: input.status,
              updatedAt: now,
              error: undefined,
            }
          : part,
      ),
      updatedAt: now,
      error: undefined,
    }
    const updated = await messageService.tryUpdateDelivery({
      ...input,
      delivery,
      expected: { attemptId: input.attemptId, revision: current.revision },
    })
    if (!updated) {
      continue
    }
    try {
      await chatQueue.add(ChatJobAction.broadcastEvent, {
        type: ChatJobAction.broadcastEvent,
        data: {
          workspaceId: input.workspaceId,
          event: {
            eventType: RealtimeEventType.messageDeliveryUpdated,
            data: {
              messageId: input.id,
              conversationId: input.conversationId,
              inboxId: input.inboxId,
              attemptId: delivery.attemptId,
              revision: delivery.revision,
              delivery: {
                version: delivery.version,
                channel: delivery.channel,
                attemptId: delivery.attemptId,
                revision: delivery.revision,
                status: delivery.status,
                updatedAt: delivery.updatedAt,
                parts: delivery.parts.map((part) => ({
                  id: part.id,
                  status: part.status,
                  ...(part.updatedAt ? { updatedAt: part.updatedAt } : {}),
                })),
              },
            },
          },
        },
      })
    } catch (error) {
      logger.warn(
        { err: error, messageId: input.id },
        "Receipt broadcast failed",
      )
    }
    return "ok" as const
  }
  return "conflict" as const
}
