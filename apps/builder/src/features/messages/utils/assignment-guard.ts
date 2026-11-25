import { ChatbotXException } from "@chatbotx.io/business/errors"
import { CONVERSATION_ASSIGNED_TO_ANOTHER_AGENT_MESSAGE } from "./assignment-error"

export const assertAdvisorCanSend = (props: {
  assignedUserId: string | null
  currentUserId: string
}) => {
  if (props.assignedUserId && props.assignedUserId !== props.currentUserId) {
    throw new ChatbotXException(
      CONVERSATION_ASSIGNED_TO_ANOTHER_AGENT_MESSAGE,
      "conversationAssignedToAnotherAgent",
      403,
    )
  }
}
