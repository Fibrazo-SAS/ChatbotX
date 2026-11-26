"use client"

import { useTranslations } from "next-intl"
import type { ComponentProps } from "react"
import { useChatStore } from "@/features/chat/store/chat-store-provider"
import { selectActiveConversation } from "@/features/chat/store/chat-store-selectors"
import { resolveConversationAssignment } from "@/features/conversations/utils/assignment"
import { useContactAssigneeOptions } from "@/features/users/provider/user-hook"
import { authClient } from "@/lib/auth/auth-client"
import { AssignedAgentBar } from "./assigned-agent-bar"
import { MessageInput } from "./message-input"
import { PostponedChatBar } from "./postponed-chat-bar"

export function MessageComposer(props: ComponentProps<typeof MessageInput>) {
  const t = useTranslations("takeChat")
  const transferT = useTranslations("transferChat")
  const { data: session } = authClient.useSession()
  const options = useContactAssigneeOptions({ autoGroup: false })
  const state = useChatStore((state) => state)
  const { assignmentNotices, transferNotices } = state
  const conversation = selectActiveConversation(state)

  if (!(conversation && session?.user.id)) {
    return null
  }
  const assignment = resolveConversationAssignment(
    conversation,
    session.user.id,
  )
  if (assignment.kind !== "another-user") {
    const postponedUntil = conversation.postponedUntil
      ? new Date(conversation.postponedUntil)
      : null
    if (postponedUntil && postponedUntil > new Date()) {
      return <PostponedChatBar conversation={conversation} />
    }
    return <MessageInput {...props} />
  }
  const advisor =
    options.find((option) => option.value === `u_${assignment.userId}`)
      ?.label ||
    (conversation.assignedUser?.id === assignment.userId
      ? conversation.assignedUser.name
      : null) ||
    t("advisorFallback")
  const wasTaken = assignmentNotices[conversation.id] === assignment.userId
  const wasTransferred =
    transferNotices?.[conversation.id] === assignment.userId

  let title = wasTaken
    ? t("takenTitle", { advisor })
    : t("blockedTitle", { advisor })
  let body = wasTaken ? t("takenBody") : t("blockedBody")
  if (wasTransferred) {
    title = transferT("blockedTitle", { advisor })
    body = transferT("blockedBody")
  }
  return <AssignedAgentBar body={body} title={title} />
}
