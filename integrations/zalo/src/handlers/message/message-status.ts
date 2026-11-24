import {
  contentTypes,
  type MessageHandlers,
  messageTypes,
} from "@chatbotx.io/sdk"
import type { ZaloAuthValue } from "../../schema"

type ZaloStatusPayload = {
  messageId: string
  status: "sent" | "delivered" | "failed" | "read"
  timestamp?: string
  customerId?: string
}

/**
 * `user_received_message` / `user_seen_message` identify the delivered or read
 * message by provider `msg_id` (or `msg_ids`). This mirrors the existing
 * `contactMarkAsRead` routing, where `sender` is the follower and `recipient`
 * is the Official Account.
 */
export const handleMessageStatus: NonNullable<
  MessageHandlers<ZaloAuthValue>["handleMessageStatus"]
> = ({
  data,
}): Promise<{
  message: {
    sourceId: string
    messageType: "outgoing"
    contentType: "text"
  }
  contact: { sourceId: string }
  postbackAction: null
  quickReplyAction: null
  ref: null
}> => {
  const payload = data.payload as ZaloStatusPayload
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
