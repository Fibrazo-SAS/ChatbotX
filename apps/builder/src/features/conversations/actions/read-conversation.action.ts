"use server"

import { chatSettingsService, conversationService } from "@chatbotx.io/business"
import { zodBigintAsString } from "@chatbotx.io/utils"
import { workspaceActionClient } from "@/lib/safe-action"

export const readConversationAction = workspaceActionClient
  .bindArgsSchemas([zodBigintAsString(), zodBigintAsString()])
  .action(async (props) => {
    const {
      bindArgsParsedInputs: [workspaceId, id],
    } = props

    // When the workspace only marks conversations read on reply, viewing the
    // conversation must not advance the read cursor. The send path updates
    // `agentLastReadAt` itself.
    const settings = await chatSettingsService.get({ workspaceId })
    if (settings.readOnlyOnReply) {
      return
    }

    await conversationService.updateReadStatus({
      workspaceId,
      id,
      agentLastReadAt: new Date(),
    })
  })
