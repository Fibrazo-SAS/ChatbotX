"use client"

import {
  type RealtimeEventData,
  RealtimeEventType,
} from "@chatbotx.io/partysocket-config"
import { useTranslations } from "next-intl"
import usePartySocket from "partysocket/react"
import { useRef } from "react"
import { toast } from "sonner"
import { useWorkspaceId } from "@/hooks/routing"
import { authClient } from "@/lib/auth/auth-client"
import type { MessageResourceWithRelations } from "../messages/schema/resource"
import { useTenantSettings } from "../tenant"
import { useChatStore } from "./store/chat-store-provider"

export function ChatRealtime() {
  const t = useTranslations()
  const seenAssignments = useRef(new Set<string>())
  const workspaceId = useWorkspaceId()
  const { wsUrl } = useTenantSettings()
  const { data: session } = authClient.useSession()

  const {
    handleNewMessage,
    markMessagesDeleted,
    markMessageFailed,
    assignMessageCommentId,
    updateMessageText,
    updateContact,
    applyConversationAssignment,
    notifyContactCustomFieldChanged,
    refreshConversationSummary,
    refreshSysbrazoTicketStatuses,
    reconcileConversations,
    reconcileMessages,
    updateMessageDelivery,
    reconcileConversationMembership,
    applyConversationPostpone,
  } = useChatStore((state) => state)

  usePartySocket({
    host: wsUrl,
    room: workspaceId,
    party: "workspaces",
    // protocol: "ws",

    query: async () => {
      const oneTimeToken = await authClient.oneTimeToken.generate()

      return {
        token: oneTimeToken.data?.token,
      }
    },

    // onOpen() {},
    onOpen() {
      // Reconnects can miss events: realtime delivery is best effort. Pull the
      // current page and the counters again instead of trusting the gap.
      reconcileConversations(workspaceId).catch(() => undefined)
      reconcileMessages(workspaceId).catch(() => undefined)
    },
    onMessage(e) {
      try {
        const { eventType, data } = JSON.parse(e.data) as RealtimeEventData
        switch (eventType) {
          case RealtimeEventType.messageCreated:
            handleNewMessage(data as MessageResourceWithRelations)
            refreshConversationSummary(workspaceId)
            break
          case RealtimeEventType.messageDeleted:
            markMessagesDeleted(data.messageIds)
            break
          case RealtimeEventType.messageIdAssigned:
            assignMessageCommentId(data.messageId, data.commentId)
            break
          case RealtimeEventType.messageFailed:
            markMessageFailed(data.messageId, data.clientId, data.error)
            break
          case RealtimeEventType.messageDeliveryUpdated:
            updateMessageDelivery(data)
            break
          case RealtimeEventType.messageUpdated:
            updateMessageText(data.messageId, data.newText, {
              newAttachmentPath: data.newAttachmentPath ?? null,
              newAttachmentPublicUrl: data.newAttachmentPublicUrl ?? null,
              newAttachmentMimeType: data.newAttachmentMimeType ?? null,
              newAttachmentWidth: data.newAttachmentWidth,
              newAttachmentHeight: data.newAttachmentHeight,
              removedAttachment: data.removedAttachment ?? false,
            })
            break
          case RealtimeEventType.contactBlocked:
            updateContact(data.contactId, {
              blockedAt: new Date(),
            })
            break
          case RealtimeEventType.contactUnblocked:
            updateContact(data.contactId, {
              blockedAt: null,
            })
            break
          case RealtimeEventType.contactCustomFieldChanged:
            notifyContactCustomFieldChanged(data.contactId)
            break
          case RealtimeEventType.sysbrazoTicketStatusChanged:
            for (const contactId of data.contactIds) {
              notifyContactCustomFieldChanged(contactId)
            }
            refreshSysbrazoTicketStatuses(
              workspaceId,
              data.conversationIds,
            ).catch(() => undefined)
            break
          case RealtimeEventType.conversationAssigned:
            applyConversationAssignment({
              ...data,
              currentUserId: session?.user.id,
            })
            refreshConversationSummary(workspaceId)
            reconcileConversationMembership(
              workspaceId,
              data.conversationIds,
            ).catch(() => undefined)
            if (
              data.assignmentKind === "transfer" &&
              data.eventId &&
              data.assignedUserId === session?.user.id &&
              data.assignedBy !== session?.user.id
            ) {
              const key = `${workspaceId}-${data.eventId}`
              if (!seenAssignments.current.has(key)) {
                seenAssignments.current.add(key)
                if (seenAssignments.current.size > 100) {
                  const oldest = seenAssignments.current.values().next().value
                  if (oldest) {
                    seenAssignments.current.delete(oldest)
                  }
                }
                toast.success(t("transferChat.receivedTitle"), {
                  description: t("transferChat.receivedDescription", {
                    contact: t("takeChat.contactFallback"),
                  }),
                })
              }
            }
            break
          case RealtimeEventType.conversationUpdated:
            if (
              data.changes.postponedUntil !== undefined &&
              data.changes.assignedUserId === undefined &&
              data.changes.assignedInboxTeamId === undefined
            ) {
              applyConversationPostpone({
                workspaceId,
                conversationIds: data.conversationIds,
                postponedUntil: data.changes.postponedUntil ?? null,
              })
              refreshConversationSummary(workspaceId)
            }
            break
          case RealtimeEventType.conversationCreated:
            refreshConversationSummary(workspaceId)
            break
          default:
            break
        }
      } catch (error) {
        console.error("Unable to parse realtime message", error)
      }
    },
    // onClose() {},
    // onError() {},
  })

  return <div />
}
