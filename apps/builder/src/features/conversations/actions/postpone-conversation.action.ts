"use server"

import { conversationService } from "@chatbotx.io/business"
import { workspaceIdrequestParams } from "@/features/common/schema"
import { workspaceActionClient } from "@/lib/safe-action"
import { postponeConversationSchema } from "../schema/action"

export const postponeConversationAction = workspaceActionClient
  .bindArgsSchemas(workspaceIdrequestParams)
  .inputSchema(postponeConversationSchema)
  .action(async ({ bindArgsParsedInputs: [workspaceId], parsedInput, ctx }) => {
    const conversation = await conversationService.postponeForAdvisor({
      workspaceId,
      ...parsedInput,
      actorUserId: ctx.user.id,
    })
    return {
      id: conversation.id,
      postponedUntil: conversation.postponedUntil,
    }
  })
