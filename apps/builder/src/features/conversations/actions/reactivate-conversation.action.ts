"use server"

import { conversationService } from "@chatbotx.io/business"
import { workspaceIdrequestParams } from "@/features/common/schema"
import { workspaceActionClient } from "@/lib/safe-action"
import { reactivateConversationSchema } from "../schema/action"

export const reactivateConversationAction = workspaceActionClient
  .bindArgsSchemas(workspaceIdrequestParams)
  .inputSchema(reactivateConversationSchema)
  .action(async ({ bindArgsParsedInputs: [workspaceId], parsedInput, ctx }) => {
    const conversation = await conversationService.reactivateForAdvisor({
      workspaceId,
      ...parsedInput,
      actorUserId: ctx.user.id,
    })
    return {
      id: conversation.id,
      postponedUntil: conversation.postponedUntil,
    }
  })
