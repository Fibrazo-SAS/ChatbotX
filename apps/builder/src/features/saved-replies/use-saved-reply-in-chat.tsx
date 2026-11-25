"use client"

import { useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { useState } from "react"
import { toast } from "sonner"
import { useChatStore } from "@/features/chat/store/chat-store-provider"
import { selectActiveConversation } from "@/features/chat/store/chat-store-selectors"
import { useWorkspaceId } from "@/hooks/routing"
import { useSavedReplyInChatAction } from "./actions/use-saved-reply-in-chat.action"
import { QuickReplyConfirmUseDialog } from "./quick-reply-confirm-use-dialog"
import type { SavedReplyResource } from "./schema/resource"

export type UseSavedReplyInChat = {
  /** The explicit confirmation flow; composer pickers stage separately. */
  requestUseInChat: (reply: SavedReplyResource) => void
  confirmUseDialog: React.ReactNode
  isSending: boolean
}

/**
 * Confirmation-based send flow, independent of the draft composer pickers.
 */
export const useSavedReplyInChat = (): UseSavedReplyInChat => {
  const t = useTranslations()
  const workspaceId = useWorkspaceId()
  const activeConversationId = useChatStore(
    (state) => state.activeConversationId,
  )
  const contactInboxId = useChatStore(
    (state) => selectActiveConversation(state)?.contactInboxes[0]?.id,
  )
  const [pendingReply, setPendingReply] = useState<SavedReplyResource | null>(
    null,
  )

  const { execute, isExecuting } = useAction(
    useSavedReplyInChatAction.bind(
      null,
      workspaceId,
      pendingReply?.id ?? "",
      activeConversationId ?? "",
      contactInboxId ?? "",
    ),
    {
      onSuccess: ({ data }) => {
        setPendingReply(null)
        if (data?.status === "windowClosed") {
          toast.error(t("quickReplies.useInChatWindowClosed"))
          return
        }
        if (data?.status === "partial") {
          toast.warning(
            t("quickReplies.useInChatPartialQueued", {
              queued: data.queuedParts.length,
              total: data.totalParts,
            }),
          )
          return
        }
        toast.success(t("quickReplies.useInChatQueued"))
      },
      onError: ({ error }) => {
        if (error.serverError) {
          toast.error(error.serverError)
        }
      },
    },
  )

  const requestUseInChat = (reply: SavedReplyResource) => {
    if (!(activeConversationId && contactInboxId)) {
      toast.error(t("quickReplies.useInChatNoConversation"))
      return
    }
    setPendingReply(reply)
  }

  return {
    requestUseInChat,
    isSending: isExecuting,
    confirmUseDialog: (
      <QuickReplyConfirmUseDialog
        isSending={isExecuting}
        onConfirm={() => {
          if (pendingReply) {
            execute()
          }
        }}
        onOpenChange={(open) => {
          if (!open) {
            setPendingReply(null)
          }
        }}
        open={Boolean(pendingReply)}
      />
    ),
  }
}
