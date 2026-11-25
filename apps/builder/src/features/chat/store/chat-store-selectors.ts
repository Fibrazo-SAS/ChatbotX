import type { ListConversationItemResource } from "@/features/conversations/schema/resource"

type ConversationSnapshots = {
  conversations: ListConversationItemResource[]
  activeConversationId: string | null
  activeConversationDetail?: ListConversationItemResource | null
}

export function selectConversationById(
  state: ConversationSnapshots,
  id: string | null,
) {
  return (
    state.conversations.find((conversation) => conversation.id === id) ??
    (state.activeConversationDetail?.id === id
      ? state.activeConversationDetail
      : null)
  )
}

export function selectActiveConversation(state: ConversationSnapshots) {
  return selectConversationById(state, state.activeConversationId)
}
