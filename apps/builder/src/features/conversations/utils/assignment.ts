export type ConversationAssignment =
  | { kind: "mine" }
  | { kind: "another-user"; userId: string }
  | { kind: "team"; teamId: string }
  | { kind: "unassigned" }

export const resolveConversationAssignment = (
  conversation: {
    assignedUserId: string | null
    assignedInboxTeamId: string | null
  },
  currentUserId: string | null | undefined,
): ConversationAssignment => {
  if (conversation.assignedUserId) {
    return conversation.assignedUserId === currentUserId
      ? { kind: "mine" }
      : { kind: "another-user", userId: conversation.assignedUserId }
  }

  if (conversation.assignedInboxTeamId) {
    return { kind: "team", teamId: conversation.assignedInboxTeamId }
  }

  return { kind: "unassigned" }
}

export const resolveTakeChatIntent = (
  assignment: ConversationAssignment,
): "disabled" | "confirm" | "take" => {
  switch (assignment.kind) {
    case "mine":
      return "disabled"
    case "another-user":
      return "confirm"
    default:
      return "take"
  }
}

export const shouldRecordTakeoverNotice = (props: {
  previousAssignedUserId: string | null
  assignedUserId: string | null
  assignedBy?: string | null
  currentUserId: string | null | undefined
}): boolean =>
  Boolean(
    props.currentUserId &&
      props.previousAssignedUserId === props.currentUserId &&
      props.assignedUserId &&
      props.assignedUserId !== props.currentUserId &&
      props.assignedBy === props.assignedUserId,
  )
