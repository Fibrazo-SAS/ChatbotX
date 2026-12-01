"use client"

import { Button } from "@chatbotx.io/ui/components/ui/button"
import { format } from "date-fns"
import { ClockIcon, Loader2Icon } from "lucide-react"
import { useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { toast } from "sonner"
import { useChatStore } from "@/features/chat/store/chat-store-provider"
import { reactivateConversationAction } from "@/features/conversations/actions/reactivate-conversation.action"
import type { ListConversationItemResource } from "@/features/conversations/schema/resource"

export function PostponedChatBar({
  conversation,
}: {
  conversation: ListConversationItemResource
}) {
  const t = useTranslations("postponeChat")
  const {
    updateConversation,
    refreshConversationSummary,
    reconcileConversationMembership,
    clearPostponeNotice,
  } = useChatStore((state) => state)
  const { executeAsync, isPending } = useAction(
    reactivateConversationAction.bind(null, conversation.workspaceId),
  )

  const postponedUntil = conversation.postponedUntil
  if (!postponedUntil) {
    return null
  }
  const time = format(new Date(postponedUntil), "HH:mm")

  const reactivate = async () => {
    const result = await executeAsync({
      conversationId: conversation.id,
      expectedPostponedUntil: new Date(postponedUntil),
      expectedAssignedUserId: conversation.assignedUserId,
      expectedAssignedInboxTeamId: conversation.assignedInboxTeamId,
    })
    if (!(result?.data && !(result.serverError || result.validationErrors))) {
      toast.error(t("reactivateFailed"))
      return
    }
    updateConversation(conversation.id, { postponedUntil: null })
    clearPostponeNotice(conversation.id)
    reconcileConversationMembership(conversation.workspaceId, [
      conversation.id,
    ]).catch(() => undefined)
    refreshConversationSummary(conversation.workspaceId)
    toast.success(t("reactivateSuccessTitle"), {
      description: t(
        conversation.assignedUserId
          ? "reactivateSuccessDescription"
          : "unassignedReactivateSuccessDescription",
      ),
    })
  }

  return (
    <div
      aria-atomic="true"
      aria-live="polite"
      className="m-3 shrink-0 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
    >
      <div className="flex items-start gap-3">
        <ClockIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-sm">{t("barTitle", { time })}</p>
          <p className="mt-1 text-xs leading-relaxed">
            {t(conversation.assignedUserId ? "barBody" : "unassignedBarBody")}
          </p>
        </div>
        <Button
          disabled={isPending}
          onClick={reactivate}
          size="sm"
          type="button"
          variant="outline"
        >
          {isPending && (
            <Loader2Icon aria-hidden="true" className="size-4 animate-spin" />
          )}
          {t("reactivate")}
        </Button>
      </div>
    </div>
  )
}
