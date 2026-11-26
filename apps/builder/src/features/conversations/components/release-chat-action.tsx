"use client"

import { useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { type ReactNode, useRef } from "react"
import { toast } from "sonner"
import { useChatStore } from "@/features/chat/store/chat-store-provider"
import { authClient } from "@/lib/auth/auth-client"
import { releaseConversationAction } from "../actions/release-conversation.action"
import type { ListConversationItemResource } from "../schema/resource"

export function ReleaseChatAction({
  conversation,
  renderTrigger,
}: {
  conversation: ListConversationItemResource
  renderTrigger: (props: {
    onClick: () => void
    disabled: boolean
  }) => ReactNode
}) {
  const t = useTranslations("releaseChat")
  const { data: session } = authClient.useSession()
  const {
    applyConversationAssignment,
    refreshConversationSummary,
    refreshConversationAssignment,
    reconcileConversationMembership,
  } = useChatStore((state) => state)
  const pending = useRef(false)
  const { executeAsync, isPending } = useAction(
    releaseConversationAction.bind(null, conversation.workspaceId),
  )

  const currentUserId = session?.user.id
  const isMine = Boolean(
    currentUserId && conversation.assignedUserId === currentUserId,
  )
  const disabled = !isMine || isPending

  const release = async () => {
    if (disabled || pending.current || !currentUserId) {
      return
    }
    pending.current = true
    try {
      const result = await executeAsync({
        conversationId: conversation.id,
        expectedAssignedUserId: conversation.assignedUserId,
        expectedAssignedInboxTeamId: conversation.assignedInboxTeamId,
      })
      if (!(result?.data && !(result.serverError || result.validationErrors))) {
        toast.error(t("failed"))
        refreshConversationAssignment(
          conversation.workspaceId,
          conversation.id,
        ).catch(() => undefined)
        return
      }
      applyConversationAssignment({
        conversationIds: [conversation.id],
        assignedUserId: null,
        assignedInboxTeamId: null,
        assignedBy: currentUserId,
        currentUserId,
        assignmentKind: "release",
      })
      refreshConversationSummary(conversation.workspaceId)
      reconcileConversationMembership(conversation.workspaceId, [
        conversation.id,
      ]).catch(() => undefined)
      toast.success(t("successTitle"), {
        description: t("successDescription"),
      })
    } catch {
      toast.error(t("failed"))
      refreshConversationAssignment(
        conversation.workspaceId,
        conversation.id,
      ).catch(() => undefined)
    } finally {
      pending.current = false
    }
  }

  return renderTrigger({
    onClick: release,
    disabled,
  })
}
