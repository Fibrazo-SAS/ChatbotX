"use server"

import { conversationService } from "@chatbotx.io/business"
import { workspaceIdrequestParams } from "@/features/common/schema"
import { workspaceActionClient } from "@/lib/safe-action"
import { transferConversationSchema } from "../schema/action"

export const transferConversationAction = workspaceActionClient
  .bindArgsSchemas(workspaceIdrequestParams)
  .inputSchema(transferConversationSchema)
  .action(async ({ bindArgsParsedInputs: [workspaceId], parsedInput, ctx }) => {
    const conversation = await conversationService.transferToAdvisor({
      workspaceId,
      conversationId: parsedInput.conversationId,
      recipientUserId: parsedInput.recipientUserId,
      actorUserId: ctx.user.id,
    })
    return {
      id: conversation.id,
      assignedUserId: conversation.assignedUserId,
      assignedInboxTeamId: conversation.assignedInboxTeamId,
    }
  })
