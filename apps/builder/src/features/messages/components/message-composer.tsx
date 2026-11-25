"use client"

import { useTranslations } from "next-intl"
import type { ComponentProps } from "react"
import { useChatStore } from "@/features/chat/store/chat-store-provider"
import { resolveConversationAssignment } from "@/features/conversations/utils/assignment"
import { useContactAssigneeOptions } from "@/features/users/provider/user-hook"
import { authClient } from "@/lib/auth/auth-client"
import { AssignedAgentBar } from "./assigned-agent-bar"
import { MessageInput } from "./message-input"

export function MessageComposer(props: ComponentProps<typeof MessageInput>) {
  const t = useTranslations("takeChat")
  const { data: session } = authClient.useSession()
  const options = useContactAssigneeOptions({ autoGroup: false })
  const { conversations, activeConversationId, assignmentNotices } =
    useChatStore((state) => state)
  const conversation = conversations.find((c) => c.id === activeConversationId)

  if (!(conversation && session?.user.id)) {
    return null
  }
  const assignment = resolveConversationAssignment(
    conversation,
    session.user.id,
  )
  if (assignment.kind !== "another-user") {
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

  return (
    <AssignedAgentBar
      body={wasTaken ? t("takenBody") : t("blockedBody")}
      title={
        wasTaken ? t("takenTitle", { advisor }) : t("blockedTitle", { advisor })
      }
    />
  )
}
