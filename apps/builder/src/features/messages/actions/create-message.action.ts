"use server"

import {
  chatSettingsService,
  contactInboxService,
  conversationService,
  renderSavedReplyText,
  resolveTenantSettings,
  savedReplyService,
  sysbrazoClientMultimediaService,
} from "@chatbotx.io/business"
import { ChatbotXException } from "@chatbotx.io/business/errors"
import { getPublicFileUrl } from "@chatbotx.io/business/utils"
import { db, eq, findOrFail } from "@chatbotx.io/database/client"
import { createMessageRepository } from "@chatbotx.io/database/repositories"
import { conversationModel } from "@chatbotx.io/database/schema"
import type {
  ContactInboxModel,
  ConversationModel,
  UserModel,
} from "@chatbotx.io/database/types"
import {
  guessFileTypeFromMimeType,
  pathJoin,
  type UploadedFile,
  uploader,
  uploadMultipleFiles,
} from "@chatbotx.io/filesystem"
import { RealtimeEventType } from "@chatbotx.io/partysocket-config"
import { createId, zodBigintAsString } from "@chatbotx.io/utils"
import {
  ChatJobAction,
  chatQueue,
  IntegrationJobAction,
  integrationQueue,
} from "@chatbotx.io/worker-config"
import {
  findMediaLibraryFileById,
  findMediaLibraryFileByPath,
} from "@/features/media-library/queries/files"
import { logger } from "@/lib/log"
import { workspaceActionClient } from "@/lib/safe-action"
import {
  type CreateMessageRequest,
  createMessageRequest,
} from "../schema/mutation"
import { assertAdvisorCanSend } from "../utils/assignment-guard"
import { isMessagingWindowExpired } from "../utils/messaging-window"

export const createMessageAction = workspaceActionClient
  .bindArgsSchemas([zodBigintAsString(), zodBigintAsString()])
  .inputSchema(createMessageRequest)
  .action(async (props) => {
    const {
      bindArgsParsedInputs: [workspaceId, conversationId],
      parsedInput,
      ctx,
    } = props

    const conversation = await findOrFail({
      table: conversationModel,
      where: {
        id: conversationId,
        workspaceId,
      },
      message: "Conversation not found",
    })

    assertAdvisorCanSend({
      assignedUserId: conversation.assignedUserId,
      currentUserId: ctx.user.id,
    })

    if (parsedInput.savedReplyId) {
      if (
        !(
          "text" in parsedInput &&
          parsedInput.text &&
          parsedInput.contactInboxId
        )
      ) {
        throw new ChatbotXException(
          "Saved reply requires text and a selected inbox",
        )
      }
      const selectedInbox = await db.query.contactInboxModel.findFirst({
        where: {
          id: parsedInput.contactInboxId,
          contactId: conversation.contactId,
        },
        with: { inbox: true },
      })
      if (!selectedInbox || selectedInbox.inbox.workspaceId !== workspaceId) {
        throw new ChatbotXException("Inbox not found")
      }
      const savedReply = await savedReplyService.findVisible({
        workspaceId,
        id: parsedInput.savedReplyId,
        userId: ctx.user.id,
      })
      // Formatting is applied only when the advisor did not rewrite the text:
      // an edited draft is sent exactly as typed.
      const unchanged = parsedInput.text.trim() === savedReply.text.trim()
      const formattedText = unchanged
        ? renderSavedReplyText(
            savedReply.textDocument,
            selectedInbox.channel === "whatsapp" ? "whatsapp" : "plain",
          )
        : null
      return sendSavedReplyParts({
        conversation,
        contactInbox: selectedInbox,
        user: ctx.user,
        imagePath: savedReply.imagePath,
        text: formattedText ?? parsedInput.text,
        caption: parsedInput.caption ?? savedReply.secondText ?? "",
      })
    }

    const contactInbox = await db.query.contactInboxModel.findFirst({
      where: {
        contactId: conversation.contactId,
        inboxId: parsedInput.inboxId ? parsedInput.inboxId : undefined,
      },
      orderBy: {
        lastMessageAt: "desc",
      },
    })
    if (!contactInbox) {
      throw new ChatbotXException("Inbox not found")
    }

    return createMessage({
      conversation,
      contactInbox,
      parsedInput,
      user: ctx.user,
      advisorUserId: ctx.user.id,
    })
  })

export type SavedReplySendResult = {
  status: "queued" | "partial" | "windowClosed"
  queuedParts: number[]
  totalParts: number
}

export const sendSavedReplyParts = async (props: {
  conversation: ConversationModel
  contactInbox: ContactInboxModel
  user: UserModel
  text: string
  imagePath: string | null
  caption: string
}): Promise<SavedReplySendResult> => {
  const { conversation, contactInbox, user, text, imagePath, caption } = props
  const queuedParts: number[] = []
  const totalParts = imagePath ? 2 : 1
  for (let part = 1; part <= totalParts; part++) {
    const missingWhatsappWindow =
      contactInbox.channel === "whatsapp" &&
      !(
        contactInbox.lastIncomingMessageAt &&
        Number.isFinite(new Date(contactInbox.lastIncomingMessageAt).getTime())
      )
    if (
      missingWhatsappWindow ||
      isMessagingWindowExpired({
        channel: contactInbox.channel,
        lastIncomingMessageAt: contactInbox.lastIncomingMessageAt,
      })
    ) {
      return {
        status: queuedParts.length ? "partial" : "windowClosed",
        queuedParts,
        totalParts,
      }
    }
    try {
      if (part === 1) {
        await createMessage({
          conversation,
          contactInbox,
          user,
          parsedInput: { text, clientId: createId() },
          requireChannelEnqueue: true,
        })
      } else if (imagePath) {
        const [buffer, head] = await Promise.all([
          uploader.getObject(imagePath),
          uploader.headObject(imagePath),
        ])
        const file = new File([new Uint8Array(buffer)], "image", {
          type: head.ContentType ?? "image/jpeg",
        })
        await createMessage({
          conversation,
          contactInbox,
          user,
          parsedInput: caption
            ? { text: caption, files: [file], clientId: createId() }
            : { files: [file], clientId: createId() },
          savedReplyImageCaption: true,
          requireChannelEnqueue: true,
        })
      }
      queuedParts.push(part)
    } catch (err) {
      logger.error(
        { err, conversationId: conversation.id, part },
        "Saved reply part failed",
      )
      return { status: "partial", queuedParts, totalParts }
    }
  }
  return { status: "queued", queuedParts, totalParts }
}

/**
 * Copies a Media Library file into a conversation-scoped path instead of
 * reusing the Media Library file's own S3 key: attachments must outlive the
 * Media Library file they were picked from, since deleting that file (or its
 * folder) later must not break an already-sent message.
 */
type CopyableMediaLibraryFile = {
  path: string
  name: string
  mimeType: string
  size: number
}

const copyMediaLibraryFileToConversationAttachment = async (props: {
  mediaLibraryFile: CopyableMediaLibraryFile
  workspaceId: string
  conversationId: string
}): Promise<UploadedFile> => {
  const { mediaLibraryFile, workspaceId, conversationId } = props

  const attachmentPath = pathJoin(
    `public/space/${workspaceId}/conversations/${conversationId}`,
    createId(),
  )
  await uploader.copyObject(mediaLibraryFile.path, attachmentPath)

  return {
    name: mediaLibraryFile.name,
    mimeType: mediaLibraryFile.mimeType,
    originPath: attachmentPath,
    size: mediaLibraryFile.size,
    fileType: guessFileTypeFromMimeType(mediaLibraryFile.mimeType),
  }
}

export const createMessage = async (props: {
  conversation: ConversationModel
  contactInbox: ContactInboxModel
  parsedInput: CreateMessageRequest
  user?: UserModel
  advisorUserId?: string
  savedReplyImageCaption?: boolean
  requireChannelEnqueue?: boolean
}) => {
  const {
    conversation,
    parsedInput,
    user,
    advisorUserId,
    contactInbox,
    savedReplyImageCaption,
    requireChannelEnqueue,
  } = props

  if ("flowId" in parsedInput) {
    await integrationQueue.add(IntegrationJobAction.sendFlow, {
      type: IntegrationJobAction.sendFlow,
      data: {
        conversationId: conversation,
        contactInboxId: contactInbox,
        flowId: parsedInput.flowId,
        nodeId: parsedInput.nodeId,
        sendFrom: "inbox",
      },
    })
    return null
  }

  if (
    contactInbox.channel === "whatsapp" &&
    isMessagingWindowExpired({
      channel: contactInbox.channel,
      lastIncomingMessageAt: contactInbox.lastIncomingMessageAt,
    })
  ) {
    throw new ChatbotXException(
      "WhatsApp messaging window is closed",
      "messagingWindowClosed",
      403,
    )
  }

  // A private reply is a DM to the commenter, not a reply within the
  // post/comment thread — Meta delivers it to the contact's inbox, not the
  // post. Route the outgoing message row (and its conversation-scoped side
  // effects below) to the contact's DM conversation instead of whichever
  // conversation is currently open, creating it if this is their first DM.
  const targetConversation = parsedInput.isPrivateReply
    ? await conversationService.findOrCreate({
        workspaceId: conversation.workspaceId,
        contactId: contactInbox.contactId,
        sourceId: null,
      })
    : conversation

  if (advisorUserId !== undefined) {
    assertAdvisorCanSend({
      assignedUserId: targetConversation.assignedUserId,
      currentUserId: advisorUserId,
    })
  }

  const { storageUrl } = await resolveTenantSettings({
    workspaceId: conversation.workspaceId,
  })

  let uploadedFiles: UploadedFile[] = []
  if ("files" in parsedInput && parsedInput.files.length > 0) {
    uploadedFiles = await uploadMultipleFiles(
      parsedInput.files,
      `public/space/${conversation.workspaceId}/conversations/${targetConversation.id}`,
    )
  } else if ("mediaFile" in parsedInput && parsedInput.mediaFile) {
    // Legacy path-based selection, still used by public oRPC APIs.
    const mediaLibraryFile = await findMediaLibraryFileByPath({
      workspaceId: conversation.workspaceId,
      path: parsedInput.mediaFile.path,
    })
    if (!mediaLibraryFile) {
      throw new ChatbotXException("Media library file not found")
    }

    uploadedFiles = [
      await copyMediaLibraryFileToConversationAttachment({
        mediaLibraryFile,
        workspaceId: conversation.workspaceId,
        conversationId: targetConversation.id,
      }),
    ]
  } else if ("mediaFileId" in parsedInput && parsedInput.mediaFileId) {
    const mediaLibraryFile = await findMediaLibraryFileById({
      workspaceId: conversation.workspaceId,
      id: parsedInput.mediaFileId,
    })
    if (!mediaLibraryFile) {
      throw new ChatbotXException("Media library file not found")
    }

    uploadedFiles = [
      await copyMediaLibraryFileToConversationAttachment({
        mediaLibraryFile,
        workspaceId: conversation.workspaceId,
        conversationId: targetConversation.id,
      }),
    ]
  } else if ("mediaFileIds" in parsedInput && parsedInput.mediaFileIds) {
    uploadedFiles = await Promise.all(
      parsedInput.mediaFileIds.map(async (mediaFileId) => {
        const mediaLibraryFile = await findMediaLibraryFileById({
          workspaceId: conversation.workspaceId,
          id: mediaFileId,
        })
        if (!mediaLibraryFile) {
          throw new ChatbotXException("Media library file not found")
        }

        return copyMediaLibraryFileToConversationAttachment({
          mediaLibraryFile,
          workspaceId: conversation.workspaceId,
          conversationId: targetConversation.id,
        })
      }),
    )
  }

  const repository = await createMessageRepository()

  const parentId = parsedInput.replyToMessageId ?? null

  const now = new Date()
  const messageInput = {
    text: "text" in parsedInput ? parsedInput.text : null,
    messageType: "outgoing" as const,
    workspaceId: conversation.workspaceId,
    conversationId: targetConversation.id,
    senderType: user ? ("user" as const) : ("api" as const),
    senderId: user?.id ?? null,
    contactInboxId: contactInbox.id,
    contentType: "text" as const,
    createdAt: now,
    type: parsedInput.replyToMessageId
      ? ("comment" as const)
      : ("message" as const),
    parentId,
    contentAttributes: {
      ...(savedReplyImageCaption ? { savedReplyImageCaption: true } : {}),
      ...(parsedInput.isPrivateReply ? { isPrivateReply: true } : {}),
      ...(parentId
        ? {}
        : {
            delivery: {
              version: 1 as const,
              channel: contactInbox.channel,
              attemptId: createId(),
              revision: 0,
              status: "queued" as const,
              parts: [],
              updatedAt: now.toISOString(),
            },
          }),
    },
  }

  const attachmentInputs = uploadedFiles.map((file) => ({
    workspaceId: conversation.workspaceId,
    conversationId: targetConversation.id,
    ...file,
  }))

  const message =
    attachmentInputs.length > 0
      ? await repository.createWithAttachments(messageInput, attachmentInputs)
      : await repository.create(messageInput)

  if ("attachments" in message && Array.isArray(message.attachments)) {
    await sysbrazoClientMultimediaService.associateMessageAttachments({
      workspaceId: conversation.workspaceId,
      conversationId: targetConversation.id,
      messageId: message.id,
      messageCreatedAt: message.createdAt,
      sourceContactId: contactInbox.contactId,
      attachments: message.attachments,
    })
  }

  await db
    .update(conversationModel)
    .set({
      agentLastReadAt: now,
      lastActivityAt: now,
      adminRepliedAt: now,
    })
    .where(eq(conversationModel.id, targetConversation.id))

  if (user) {
    const settings = await chatSettingsService.get({
      workspaceId: conversation.workspaceId,
    })
    if (settings.assignReplyToAgent) {
      try {
        await conversationService.claimUnassignedForAgent({
          workspaceId: conversation.workspaceId,
          conversationId: targetConversation.id,
          actorUserId: user.id,
        })
      } catch (err) {
        // The message is already persisted; the assignment is a best-effort
        // side effect and must not turn a successful send into an error.
        logger.warn(
          { err, conversationId: targetConversation.id },
          "reply assignment failed",
        )
      }
    }
  }

  await contactInboxService.updateTracking({
    contactInboxId: contactInbox.id,
    contactId: contactInbox.contactId,
    workspaceId: conversation.workspaceId,
    data: {
      firstInteractionAt: message.createdAt,
      lastMessageAt: message.createdAt,
    },
  })

  const attachments =
    "attachments" in message && Array.isArray(message.attachments)
      ? message.attachments
      : []
  const messageWithAttachments = {
    ...message,
    attachments: attachments.map((attachment) => ({
      ...attachment,
      url: getPublicFileUrl(attachment.originPath, storageUrl),
    })),
  }

  const promises: Promise<unknown>[] = [
    chatQueue.add(ChatJobAction.broadcastEvent, {
      type: ChatJobAction.broadcastEvent,
      data: {
        workspaceId: messageWithAttachments.workspaceId,
        event: {
          eventType: RealtimeEventType.messageCreated,
          data: {
            ...messageWithAttachments,
            clientId: parsedInput.clientId,
          },
        },
      },
    }),
    chatQueue.add(ChatJobAction.sendChannelMessage, {
      type: ChatJobAction.sendChannelMessage,
      data: {
        conversation: targetConversation,
        contactInbox,
        message: {
          ...messageWithAttachments,
          clientId: parsedInput.clientId,
          parentCreatedAt: parsedInput.replyToMessageCreatedAt ?? null,
        },
        sendFrom: "inbox",
      },
    }),
    ...(user && messageInput.text
      ? [
          chatQueue.add(ChatJobAction.checkOutboundAutomatedResponse, {
            type: ChatJobAction.checkOutboundAutomatedResponse,
            data: {
              conversation: targetConversation,
              contactInbox,
              message: { id: message.id, text: messageInput.text },
            },
          }),
        ]
      : []),
  ]

  const results = await Promise.allSettled(promises)
  if (requireChannelEnqueue && results[1]?.status === "rejected") {
    throw results[1].reason
  }

  return messageWithAttachments
}
