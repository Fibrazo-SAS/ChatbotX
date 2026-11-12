"use server"

import { savedReplyService } from "@chatbotx.io/business"
import { db, findOrFail } from "@chatbotx.io/database/client"
import { conversationModel } from "@chatbotx.io/database/schema"
import { zodBigintAsString } from "@chatbotx.io/utils"
import {
  type SavedReplySendResult,
  sendSavedReplyParts,
} from "@/features/messages/actions/create-message.action"
import { workspaceActionClient } from "@/lib/safe-action"

export type UseSavedReplyInChatResult = SavedReplySendResult

export const useSavedReplyInChatAction = workspaceActionClient
  .bindArgsSchemas([
    zodBigintAsString(),
    zodBigintAsString(),
    zodBigintAsString(),
    zodBigintAsString(),
  ] as const)
  .action(
    async ({
      bindArgsParsedInputs: [
        workspaceId,
        savedReplyId,
        conversationId,
        contactInboxId,
      ],
      ctx,
    }): Promise<UseSavedReplyInChatResult> => {
      const savedReply = await savedReplyService.findVisible({
        workspaceId,
        id: savedReplyId,
        userId: ctx.user.id,
      })
      const conversation = await findOrFail({
        table: conversationModel,
        where: { id: conversationId, workspaceId },
        message: "Conversation not found",
      })
      const contactInbox = await db.query.contactInboxModel.findFirst({
        where: { id: contactInboxId, contactId: conversation.contactId },
        with: { inbox: true },
      })
      if (!contactInbox || contactInbox.inbox.workspaceId !== workspaceId) {
        throw new Error("Inbox not found")
      }
      return sendSavedReplyParts({
        conversation,
        contactInbox,
        user: ctx.user,
        text: savedReply.text,
        imagePath: savedReply.imagePath,
        caption: savedReply.secondText ?? "",
      })
    },
  )
