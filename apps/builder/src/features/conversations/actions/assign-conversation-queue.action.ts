"use server"

import { conversationService } from "@chatbotx.io/business"
import { workspaceIdrequestParams } from "@/features/common/schema"
import { workspaceActionClient } from "@/lib/safe-action"
import { assignConversationQueueSchema } from "../schema/action"

export const assignConversationQueueAction = workspaceActionClient
  .bindArgsSchemas(workspaceIdrequestParams)
  .inputSchema(assignConversationQueueSchema)
  .action(async ({ bindArgsParsedInputs: [workspaceId], parsedInput, ctx }) => {
    const conversation = await conversationService.assignToQueueForAdvisor({
      workspaceId,
      ...parsedInput,
      actorUserId: ctx.user.id,
    })
    return {
      id: conversation.id,
      assignedUserId: conversation.assignedUserId,
      assignedInboxTeamId: conversation.assignedInboxTeamId,
    }
  })
