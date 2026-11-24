import {
  contentTypes,
  type MessageHandlers,
  messageTypes,
} from "@chatbotx.io/sdk"
import type { MessengerAuthValue } from "../../schema"

type MessengerStatusPayload = {
  messageId: string
  status: "sent" | "delivered" | "failed" | "read"
  customerId?: string
}

/**
 * Delivery receipts identify the message by provider `mid`. Messenger read
 * receipts only carry a watermark timestamp, so they are not reported here.
 */
export const handleMessageStatus: NonNullable<
  MessageHandlers<MessengerAuthValue>["handleMessageStatus"]
> = ({ data }) => {
  const payload = data.payload as MessengerStatusPayload
  return Promise.resolve({
    message: {
      sourceId: payload.messageId,
      messageType: messageTypes.enum.outgoing,
      contentType: contentTypes.enum.text,
    },
    contact: { sourceId: payload.customerId ?? "" },
    postbackAction: null,
    quickReplyAction: null,
    ref: null,
  })
}
