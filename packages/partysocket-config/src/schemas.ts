export const RealtimeEventType = {
  messageCreated: "messageCreated",
  messageDeleted: "messageDeleted",
  messageUpdated: "messageUpdated",
  messageIdAssigned: "messageIdAssigned",
  messageFailed: "messageFailed",
  messageDeliveryUpdated: "messageDeliveryUpdated",
  typing: "typing",
  contactBlocked: "contactBlocked",
  contactUnblocked: "contactUnblocked",
  contactCustomFieldChanged: "contactCustomFieldChanged",
  conversationAssigned: "conversationAssigned",
  notifyExportResult: "notifyExportResult",
  conversationCreated: "conversationCreated",
  conversationUpdated: "conversationUpdated",
  sysbrazoTicketStatusChanged: "sysbrazoTicketStatusChanged",
} as const

export type RealtimeEventCreateMessage = {
  eventType: typeof RealtimeEventType.messageCreated
  data: unknown
}

export type RealtimeEventMessageDeleted = {
  eventType: typeof RealtimeEventType.messageDeleted
  data: {
    messageIds: string[]
  }
}

export type RealtimeEventMessageIdAssigned = {
  eventType: typeof RealtimeEventType.messageIdAssigned
  data: {
    messageId: string
    commentId: string
  }
}

export type RealtimeEventMessageUpdated = {
  eventType: typeof RealtimeEventType.messageUpdated
  data: {
    messageId: string
    newText: string
    newAttachmentPath?: string | null
    newAttachmentPublicUrl?: string | null
    newAttachmentMimeType?: string | null
    newAttachmentWidth?: number
    newAttachmentHeight?: number
    removedAttachment?: boolean
  }
}

export type RealtimeEventMessageFailed = {
  eventType: typeof RealtimeEventType.messageFailed
  data: {
    messageId: string
    clientId?: string
    error: string | null
  }
}

export type RealtimeMessageDeliveryError = {
  source: "provider" | "transport" | "local"
  provider: string
  code?: string | number
  subcode?: string | number
  httpStatus?: number
  message: string
  details?: Record<string, string | number | boolean | null>
}

export type RealtimeMessageDeliveryPart = {
  id: string
  status:
    | "not_dispatched"
    | "sending"
    | "accepted"
    | "delivered"
    | "read"
    | "failed"
    | "unknown"
  providerMessageId?: string
  updatedAt?: string
  error?: RealtimeMessageDeliveryError
}

/**
 * Safe, bounded projection of the persisted delivery record. Realtime events
 * must not carry raw provider payloads or exception objects.
 */
export type RealtimeMessageDelivery = {
  version: 1
  channel: string
  attemptId: string
  revision: number
  status:
    | "queued"
    | "sending"
    | "sent"
    | "delivered"
    | "read"
    | "failed"
    | "unknown"
  parts: RealtimeMessageDeliveryPart[]
  updatedAt: string
  error?: RealtimeMessageDeliveryError
}

export type RealtimeEventMessageDeliveryUpdated = {
  eventType: typeof RealtimeEventType.messageDeliveryUpdated
  data: {
    messageId: string
    conversationId: string
    inboxId: string
    attemptId: string
    revision: number
    delivery: RealtimeMessageDelivery
  }
}

export type RealtimeEventTyping = {
  eventType: typeof RealtimeEventType.typing
  data: {
    conversationId: string
    typing: boolean
    seconds: number
  }
}

export type RealtimeEventContactCommon = {
  eventType:
    | typeof RealtimeEventType.contactBlocked
    | typeof RealtimeEventType.contactUnblocked
  data: {
    contactId: string
  }
}

export type RealtimeEventContactCustomFieldChanged = {
  eventType: typeof RealtimeEventType.contactCustomFieldChanged
  data: {
    contactId: string
    changes: Array<{
      name: string
      value: string | null
    }>
  }
}

export type RealtimeEventConversationAssigned = {
  eventType: typeof RealtimeEventType.conversationAssigned
  data: {
    conversationIds: string[]
    assignedUserId: string | null
    assignedInboxTeamId: string | null
    assignedBy?: string | null
    assignmentKind?: "transfer" | "take" | "release" | "queue"
    eventId?: string
  }
}

export type RealtimeEventNotifyExportResult = {
  eventType: typeof RealtimeEventType.notifyExportResult
  data: {
    outputPath: string
    status: "pending" | "processing" | "completed" | "failed"
    error?: string
  }
}

export type RealtimeEventConversationCreated = {
  eventType: typeof RealtimeEventType.conversationCreated
  // Full conversation row — shape owned by @chatbotx.io/business's
  // ConversationModel; kept as `unknown` here to avoid a dependency from this
  // package (imported client-side) on the database schema package.
  data: unknown
}

export type RealtimeEventConversationUpdatedChanges = {
  archivedAt?: string | null
  assignedUserId?: string | null
  assignedInboxTeamId?: string | null
  followed?: boolean
  agentLastReadAt?: string | null
  botEnabled?: boolean
  postponedUntil?: string | null
}

export type RealtimeEventConversationUpdated = {
  eventType: typeof RealtimeEventType.conversationUpdated
  data: {
    conversationIds: string[]
    changes: RealtimeEventConversationUpdatedChanges
  }
}

export type RealtimeEventSysbrazoTicketStatusChanged = {
  eventType: typeof RealtimeEventType.sysbrazoTicketStatusChanged
  data: {
    contactIds: string[]
    conversationIds: string[]
  }
}

export type RealtimeEventData =
  | RealtimeEventCreateMessage
  | RealtimeEventMessageDeleted
  | RealtimeEventMessageIdAssigned
  | RealtimeEventMessageUpdated
  | RealtimeEventMessageFailed
  | RealtimeEventMessageDeliveryUpdated
  | RealtimeEventContactCommon
  | RealtimeEventContactCustomFieldChanged
  | RealtimeEventConversationAssigned
  | RealtimeEventTyping
  | RealtimeEventNotifyExportResult
  | RealtimeEventConversationCreated
  | RealtimeEventConversationUpdated
  | RealtimeEventSysbrazoTicketStatusChanged
