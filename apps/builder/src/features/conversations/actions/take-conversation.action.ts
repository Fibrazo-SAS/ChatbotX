"use server"

import { conversationService } from "@chatbotx.io/business"
import { workspaceIdrequestParams } from "@/features/common/schema"
import { workspaceActionClient } from "@/lib/safe-action"
import { takeConversationSchema } from "../schema/action"

export const takeConversationAction = workspaceActionClient
  .bindArgsSchemas(workspaceIdrequestParams)
  .inputSchema(takeConversationSchema)
  .action(async ({ bindArgsParsedInputs: [workspaceId], parsedInput, ctx }) => {
    const conversation = await conversationService.takeForAdvisor({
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
