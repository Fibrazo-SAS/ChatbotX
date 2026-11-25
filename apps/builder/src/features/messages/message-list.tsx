"use client"

import { Skeleton } from "@chatbotx.io/ui/components/ui/skeleton"
import { useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { useEffect, useRef, useState } from "react"
import { type GridComponents, Virtuoso } from "react-virtuoso"
import { toast } from "sonner"
import { useWorkspaceId } from "@/hooks/routing"
import { authClient } from "@/lib/auth/auth-client"
import { useChatStore } from "../chat/store/chat-store-provider"
import { selectActiveConversation } from "../chat/store/chat-store-selectors"
import { ConversationInfo } from "../conversations/components/conversation-info"
import { resolveConversationAssignment } from "../conversations/utils/assignment"
import { changeMessageAttributesAction } from "./actions/change-message-attributes.action"
import { deleteMessageAction } from "./actions/delete-message.action"
import { editMessageAction } from "./actions/edit-message.action"
import { retryMessageAction } from "./actions/retry-message.action"
import { MessageItem } from "./components/message-item"
import type { MessageResourceWithRelations } from "./schema/resource"
import { CONVERSATION_ASSIGNED_TO_ANOTHER_AGENT_MESSAGE } from "./utils/assignment-error"
import { isMessagingWindowExpired } from "./utils/messaging-window"

const MESSAGE_LIST_PER_PAGE = 20
const START_INDEX = 100_000

export function MessageList() {
  const workspaceId = useWorkspaceId()
  const t = useTranslations()
  const { data: session } = authClient.useSession()
  const activeConversation = useChatStore(selectActiveConversation)

  const {
    messages,
    loadMoreMessages,
    isLoadMoreMessage,
    hasNextMessagePage,
    activeConversationId,
    setReplyToMessage,
    markMessagesDeleted,
    markMessagesRestored,
    updateMessageText,
    updateMessageAttributes,
    refreshConversationAssignment,
  } = useChatStore((state) => state)

  const { execute: deleteMessage } = useAction(
    deleteMessageAction.bind(null, workspaceId, activeConversationId ?? ""),
    {
      onSuccess: () => {
        toast.success(t("messages.deleteMessageSuccess"))
      },
      onError: ({ error, input }) => {
        markMessagesRestored([input.id])
        toast.error(error.serverError)
      },
    },
  )

  const [retryResult, setRetryResult] = useState<{
    id: string
    status: "queued" | "failed"
  } | null>(null)
  const [windowNow, setWindowNow] = useState(() => new Date())
  useEffect(() => {
    const interval = setInterval(() => setWindowNow(new Date()), 60_000)
    return () => clearInterval(interval)
  }, [])
  const { execute: retryMessage, isExecuting: isRetryingMessage } = useAction(
    retryMessageAction.bind(null, workspaceId),
    {
      onError: ({ error, input }) => {
        setRetryResult({ id: input.id, status: "failed" })
        if (
          error.serverError === CONVERSATION_ASSIGNED_TO_ANOTHER_AGENT_MESSAGE
        ) {
          toast.error(t("takeChat.assignedToAnotherAgentError"))
          const message = messages.find((item) => item.id === input.id)
          if (message) {
            refreshConversationAssignment(
              workspaceId,
              message.conversationId,
            ).catch(() => undefined)
          }
        } else if (error.serverError) {
          toast.error(error.serverError)
        }
      },
      onSuccess: ({ input }) => {
        setRetryResult({ id: input.id, status: "queued" })
      },
    },
  )

  const { execute: editMessage } = useAction(
    editMessageAction.bind(null, workspaceId, activeConversationId ?? ""),
    {
      onSuccess: ({ data }) => {
        if (data?.messageId) {
          updateMessageText(data.messageId, data.newText, {
            newAttachmentPath: data.newAttachmentPath,
            newAttachmentPublicUrl: data.newAttachmentPublicUrl,
            newAttachmentMimeType: data.newAttachmentMimeType,
            newAttachmentWidth: data.newAttachmentWidth,
            newAttachmentHeight: data.newAttachmentHeight,
            removedAttachment: data.removedAttachment,
          })
        }
        toast.success(t("messages.editMessageSuccess"))
      },
      onError: ({ error }) => {
        toast.error(error.serverError)
      },
    },
  )

  const { execute: changeMessageAttributes } = useAction(
    changeMessageAttributesAction.bind(
      null,
      workspaceId,
      activeConversationId ?? "",
    ),
    {
      onSuccess: ({ data, input }) => {
        if (data?.messageId) {
          const current = messages.find((m) => m.id === data.messageId)
          const currentAttrs =
            (current?.attributes as {
              liked?: boolean
              hidden?: boolean
            } | null) ?? {}
          updateMessageAttributes(data.messageId, {
            liked:
              input.liked === undefined
                ? (currentAttrs.liked ?? false)
                : input.liked,
            hidden:
              input.hidden === undefined
                ? (currentAttrs.hidden ?? false)
                : input.hidden,
          })
        }
      },
      onError: ({ error }) => {
        toast.error(error.serverError)
      },
    },
  )

  const handleReplyComment = (comment: { commentId: string; text: string }) => {
    const message = messages.find((m) => m.sourceId === comment.commentId)
    if (message) {
      setReplyToMessage(message)
    }
  }

  const handlePrivateReplyComment = (comment: {
    commentId: string
    text: string
  }) => {
    const message = messages.find((m) => m.sourceId === comment.commentId)
    if (message) {
      setReplyToMessage(message, true)
    }
  }

  const handleDeleteComment = ({
    id,
    createdAt,
  }: {
    id: string
    createdAt: Date
  }) => {
    markMessagesDeleted([id])
    deleteMessage({
      id,
      createdAt,
    })
  }

  const handleEditMessage = (message: {
    id: string
    createdAt: Date
    text: string
    newAttachmentPath?: string
    newAttachmentPublicUrl?: string
    newAttachmentMimeType?: string
    newAttachmentName?: string
    newAttachmentSize?: number
    removeAttachment?: boolean
  }) => {
    editMessage({
      messageId: message.id,
      createdAt: message.createdAt,
      newText: message.text,
      newAttachmentPath: message.newAttachmentPath,
      newAttachmentPublicUrl: message.newAttachmentPublicUrl,
      newAttachmentMimeType: message.newAttachmentMimeType,
      newAttachmentName: message.newAttachmentName,
      newAttachmentSize: message.newAttachmentSize,
      removeAttachment: message.removeAttachment,
    })
  }

  const handleChangeLikeState = (message: MessageResourceWithRelations) => {
    const current =
      (message.attributes as { liked?: boolean; hidden?: boolean } | null) ?? {}
    changeMessageAttributes({
      messageId: message.id,
      createdAt: message.createdAt,
      liked: !current.liked,
    })
  }

  const handleChangeHideState = (message: MessageResourceWithRelations) => {
    const current =
      (message.attributes as { liked?: boolean; hidden?: boolean } | null) ?? {}
    changeMessageAttributes({
      messageId: message.id,
      createdAt: message.createdAt,
      hidden: !current.hidden,
    })
  }

  const [firstItemIndex, setFirstItemIndex] = useState(START_INDEX)
  const prevLengthRef = useRef(0)
  const prependPendingRef = useRef(false)
  const didAutoSelectCommentRef = useRef(false)

  // biome-ignore lint/correctness/useExhaustiveDependencies: wip
  useEffect(() => {
    setFirstItemIndex(START_INDEX)
    prevLengthRef.current = 0
    prependPendingRef.current = false
    didAutoSelectCommentRef.current = false
    if (activeConversationId) {
      loadMoreMessages(workspaceId, MESSAGE_LIST_PER_PAGE)
    }
  }, [activeConversationId])

  // biome-ignore lint/correctness/useExhaustiveDependencies: only runs once per conversation activation
  useEffect(() => {
    if (didAutoSelectCommentRef.current) {
      return
    }
    if (messages.length === 0) {
      return
    }
    didAutoSelectCommentRef.current = true
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i]
      if (
        message.messageType === "incoming" &&
        message.type === "comment" &&
        message.deletedAt == null &&
        message.sourceId
      ) {
        setReplyToMessage(message)
        break
      }
    }
  }, [messages])

  useEffect(() => {
    const prevLength = prevLengthRef.current
    const delta = messages.length - prevLength
    if (delta > 0 && prependPendingRef.current) {
      setFirstItemIndex((idx) => idx - delta)
      prependPendingRef.current = false
    }
    prevLengthRef.current = messages.length
  }, [messages.length])

  const loadMoreItems = () => {
    if (isLoadMoreMessage || !hasNextMessagePage || messages.length === 0) {
      return
    }
    prependPendingRef.current = true
    loadMoreMessages(workspaceId, MESSAGE_LIST_PER_PAGE)
  }

  return (
    <div className="flex flex-1 flex-col px-3">
      <Virtuoso
        alignToBottom={true}
        components={{
          List: MessageComponentList,
          Header: MessageComponentHeader,
        }}
        data={messages}
        firstItemIndex={firstItemIndex}
        followOutput
        initialTopMostItemIndex={{ index: "LAST" }}
        itemContent={(_, message) => {
          const contactInbox = activeConversation?.contactInboxes.find(
            (item) => item.id === message.contactInboxId,
          )
          const handledByAnotherAdvisor =
            !(session?.user.id && activeConversation) ||
            resolveConversationAssignment(activeConversation, session.user.id)
              .kind === "another-user"
          const lastLoadedIncomingMessage = messages
            .filter(
              (item) =>
                item.contactInboxId === message.contactInboxId &&
                item.messageType === "incoming",
            )
            .reduce<Date | null>(
              (latest, item) =>
                !latest || new Date(item.createdAt) > latest
                  ? new Date(item.createdAt)
                  : latest,
              null,
            )
          const lastIncomingMessageAt =
            lastLoadedIncomingMessage &&
            (!contactInbox?.lastIncomingMessageAt ||
              lastLoadedIncomingMessage >
                new Date(contactInbox.lastIncomingMessageAt))
              ? lastLoadedIncomingMessage
              : (contactInbox?.lastIncomingMessageAt ?? null)
          const retryWindowClosed =
            (
              message.contentAttributes as {
                delivery?: { channel?: string }
              } | null
            )?.delivery?.channel === "whatsapp" &&
            (!contactInbox ||
              isMessagingWindowExpired({
                channel: "whatsapp",
                lastIncomingMessageAt,
                now: windowNow,
              }))

          return (
            <MessageItem
              key={message.id}
              message={message}
              onChangeHide={() => handleChangeHideState(message)}
              onChangeLike={() => handleChangeLikeState(message)}
              onDelete={() => {
                handleDeleteComment({
                  id: message.id,
                  createdAt: message.createdAt,
                })
              }}
              onEdit={handleEditMessage}
              onPrivateReply={handlePrivateReplyComment}
              onReply={handleReplyComment}
              onRetryMessage={
                handledByAnotherAdvisor ? undefined : retryMessage
              }
              retryPending={isRetryingMessage}
              retryResult={
                retryResult?.id === message.id ? retryResult.status : undefined
              }
              retryWindowClosed={retryWindowClosed}
              selectedButtonLabel={getSelectedButtonLabel(messages, message)}
            />
          )
        }}
        startReached={loadMoreItems}
      />
    </div>
  )
}

const getSelectedButtonLabel = (
  messages: MessageResourceWithRelations[],
  message: MessageResourceWithRelations,
) => {
  const messageIndex = messages.findIndex((item) => item.id === message.id)
  if (messageIndex < 0) {
    return
  }
  const followingMessage = messages[messageIndex + 1]
  const contentAttributes = message?.contentAttributes as
    | {
        payload?: {
          buttons?: Array<{ label: string }>
          templateType?: string
        }
        type?: string
      }
    | undefined

  if (
    message?.messageType !== "outgoing" ||
    contentAttributes?.type !== "template" ||
    contentAttributes.payload?.templateType !== "button" ||
    followingMessage?.messageType !== "incoming" ||
    !followingMessage.text
  ) {
    return
  }

  const selectedText = followingMessage.text.trim().toLocaleLowerCase()
  return contentAttributes.payload.buttons?.find(
    (button) => button.label.trim().toLocaleLowerCase() === selectedText,
  )?.label
}

const MessageComponentHeader: GridComponents["Header"] = () => {
  const { isLoadMoreMessage } = useChatStore((state) => state)

  return (
    <>
      <ConversationInfo />
      {isLoadMoreMessage && (
        <div className="flex items-center space-x-2 px-3 py-2">
          <Skeleton className="h-8 w-3/5 rounded-xl" />
        </div>
      )}
    </>
  )
}

const MessageComponentList: GridComponents["List"] = ({
  children,
  ...props
}) => (
  <div
    {...props}
    className="virtuoso-item-list flex flex-col gap-1.5 [&>div:first-child]:mt-3"
  >
    {children}
  </div>
)
