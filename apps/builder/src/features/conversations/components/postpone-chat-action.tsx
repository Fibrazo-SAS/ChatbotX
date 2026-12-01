"use client"

import {
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@chatbotx.io/ui/components/ui/dropdown-menu"
import { ClockIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { useRef } from "react"
import { toast } from "sonner"
import { useChatStore } from "@/features/chat/store/chat-store-provider"
import { authClient } from "@/lib/auth/auth-client"
import { postponeConversationAction } from "../actions/postpone-conversation.action"
import type { ListConversationItemResource } from "../schema/resource"
import { resolveConversationAssignment } from "../utils/assignment"

const durations = [1, 4, 8, 12] as const
type Duration = (typeof durations)[number]
const durationKey = {
  1: "hour1",
  4: "hour4",
  8: "hour8",
  12: "hour12",
} as const

export function PostponeChatAction({
  conversation,
}: {
  conversation: ListConversationItemResource
}) {
  const t = useTranslations("postponeChat")
  const { data: session } = authClient.useSession()
  const {
    applyConversationPostpone,
    refreshConversationSummary,
    refreshConversationAssignment,
    setPostponeNotice,
    updateConversation,
  } = useChatStore((state) => state)
  const pending = useRef(false)
  const { executeAsync, isPending } = useAction(
    postponeConversationAction.bind(null, conversation.workspaceId),
  )

  const assignment = resolveConversationAssignment(
    conversation,
    session?.user.id,
  )
  const canPostpone =
    assignment.kind === "mine" || assignment.kind === "unassigned"
  const disabled = !(session?.user.id && canPostpone) || isPending

  const postpone = async (hours: Duration) => {
    if (disabled || pending.current) {
      return
    }
    pending.current = true
    try {
      const result = await executeAsync({
        conversationId: conversation.id,
        hours,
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
      if (!result.data.postponedUntil) {
        toast.error(t("failed"))
        return
      }
      const postponedUntil = new Date(result.data.postponedUntil)
      updateConversation(conversation.id, { postponedUntil })
      setPostponeNotice(conversation.id, hours)
      applyConversationPostpone({
        workspaceId: conversation.workspaceId,
        conversationIds: [conversation.id],
        postponedUntil: postponedUntil.toISOString(),
      })
      refreshConversationSummary(conversation.workspaceId)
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

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={disabled}>
        <ClockIcon aria-hidden="true" />
        {t("action")}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        {durations.map((hours) => (
          <DropdownMenuItem
            disabled={disabled}
            key={hours}
            onClick={() => postpone(hours)}
          >
            {t(durationKey[hours])}
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
