"use server"

import { conversationService } from "@chatbotx.io/business"
import { workspaceIdrequestParams } from "@/features/common/schema"
import { workspaceActionClient } from "@/lib/safe-action"
import { releaseConversationSchema } from "../schema/action"

export const releaseConversationAction = workspaceActionClient
  .bindArgsSchemas(workspaceIdrequestParams)
  .inputSchema(releaseConversationSchema)
  .action(async ({ bindArgsParsedInputs: [workspaceId], parsedInput, ctx }) => {
    const conversation = await conversationService.releaseForAdvisor({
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
