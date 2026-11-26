"use client"

import { Button } from "@chatbotx.io/ui/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chatbotx.io/ui/components/ui/dropdown-menu"
import {
  ArchiveIcon,
  ArchiveXIcon,
  ArrowLeftRightIcon,
  EllipsisVerticalIcon,
  LogOutIcon,
  MailIcon,
  StarIcon,
  StarOffIcon,
  TrashIcon,
  UserLockIcon,
  UserPlusIcon,
  UsersIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { toast } from "sonner"
import { useWorkspaceId } from "@/hooks/routing"
import { useChatStore } from "../chat/store/chat-store-provider"
import { blockContactAction } from "../contacts/actions/block-contact.action"
import { unblockContactAction } from "../contacts/actions/unblock-contact.action"
import DeleteContactDialog from "../contacts/components/remove-contact-dialog"
import { archiveConversationAction } from "./actions/archive-conversation.action"
import { followConversationAction } from "./actions/follow-conversation.action"
import { unarchiveConversationAction } from "./actions/unarchive-conversation.action"
import { unfollowConversationAction } from "./actions/unfollow-conversation.action"
import { unreadConversationAction } from "./actions/unread-conversation.action"
import { AssignQueueAction } from "./components/assign-queue-action"
import { PostponeChatAction } from "./components/postpone-chat-action"
import { ReleaseChatAction } from "./components/release-chat-action"
import { TakeChatAction } from "./components/take-chat-action"
import { TransferChatAction } from "./components/transfer-chat-action"
import type { ListConversationItemResource } from "./schema/resource"

type ConversationActionProps = {
  conversation: ListConversationItemResource
}

export function ConversationAction({ conversation }: ConversationActionProps) {
  const t = useTranslations()
  const workspaceId = useWorkspaceId()

  const {
    deleteConversation,
    updateConversation,
    resetState: resetConversationState,
    loadMoreConversations,
  } = useChatStore((state) => state)

  const { execute: followUpFn, isExecuting: isFollowingUp } = useAction(
    followConversationAction.bind(null, workspaceId, conversation.id),
    {
      onSuccess: () => {
        updateConversation(conversation.id, {
          followed: true,
        })
      },
      onError: ({ error }) => {
        if (error.serverError) {
          toast.error(error.serverError)
        }
      },
    },
  )

  const { execute: removeFollowUpFn, isExecuting: isRemovingFollowUp } =
    useAction(
      unfollowConversationAction.bind(null, workspaceId, conversation.id),
      {
        onSuccess: () => {
          updateConversation(conversation.id, {
            followed: false,
          })
        },
        onError: ({ error }) => {
          if (error.serverError) {
            toast.error(error.serverError)
          }
        },
      },
    )

  const { execute: unreadFn, isExecuting: isMarkingUnread } = useAction(
    unreadConversationAction.bind(null, workspaceId, conversation.id),
    {
      onSuccess: (result) => {
        updateConversation(conversation.id, {
          agentLastReadAt: new Date(result.data?.agentLastReadAt ?? new Date()),
        })
      },
      onError: ({ error }) => {
        if (error.serverError) {
          toast.error(error.serverError)
        }
      },
    },
  )

  const { execute: archiveFn, isExecuting: isArchiving } = useAction(
    archiveConversationAction.bind(null, workspaceId),
    {
      onSuccess: () => {
        // updateConversation(conversation.id, {
        //   archivedAt: new Date(),
        // })

        // Reload conversation list
        resetConversationState()
        loadMoreConversations(workspaceId)
      },
      onError: ({ error }) => {
        if (error.serverError) {
          toast.error(error.serverError)
        }
      },
    },
  )

  const { execute: unarchiveFn, isExecuting: isUnarchiving } = useAction(
    unarchiveConversationAction.bind(null, workspaceId),
    {
      onSuccess: () => {
        // updateConversation(conversation.id, {
        //   archivedAt: null,
        // })

        // Reload conversation list
        resetConversationState()
        loadMoreConversations(workspaceId)
      },
      onError: ({ error }) => {
        if (error.serverError) {
          toast.error(error.serverError)
        }
      },
    },
  )

  const { execute: blockContactFn, isExecuting: isBlockingContact } = useAction(
    blockContactAction.bind(null, workspaceId, conversation.contactId),
    {
      onSuccess: () => {
        // updateContact(conversation.contactId, {
        //   blockedAt: new Date(),
        // })

        // Reload conversation list
        resetConversationState()
        loadMoreConversations(workspaceId)
      },
      onError: ({ error }) => {
        if (error.serverError) {
          toast.error(error.serverError)
        }
      },
    },
  )

  const { execute: unblockContactFn } = useAction(
    unblockContactAction.bind(null, workspaceId, conversation.contactId),
    {
      onSuccess: () => {
        // updateContact(conversation.contactId, {
        //   blockedAt: null,
        // })

        // Reload conversation list
        resetConversationState()
        loadMoreConversations(workspaceId)
      },
      onError: ({ error }) => {
        if (error.serverError) {
          toast.error(error.serverError)
        }
      },
    },
  )

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost">
            <EllipsisVerticalIcon />
          </Button>
        }
      />
      <DropdownMenuContent className="w-80">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t("takeChat.menuGroup")}</DropdownMenuLabel>
          <TakeChatAction
            conversation={conversation}
            key={conversation.id}
            renderTrigger={({
              onClick,
              disabled,
              isMine,
              isOther,
              advisorName,
            }) => (
              <DropdownMenuItem
                className="items-start"
                closeOnClick={false}
                disabled={disabled}
                onClick={onClick}
              >
                <UserPlusIcon aria-hidden="true" className="mt-0.5" />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium">{t("takeChat.action")}</span>
                  <span className="text-muted-foreground text-xs leading-snug">
                    {isMine && t("takeChat.menuHintMine")}
                    {isOther &&
                      t("takeChat.menuHint", { advisor: advisorName })}
                    {!(isMine || isOther) && t("takeChat.menuHintAvailable")}
                  </span>
                </span>
              </DropdownMenuItem>
            )}
          />
          <ReleaseChatAction
            conversation={conversation}
            key={`release-${conversation.id}`}
            renderTrigger={({ disabled, onClick }) => (
              <DropdownMenuItem disabled={disabled} onClick={onClick}>
                <LogOutIcon aria-hidden="true" />
                {t("releaseChat.action")}
              </DropdownMenuItem>
            )}
          />
          <TransferChatAction
            conversation={conversation}
            key={`transfer-${conversation.id}`}
            renderTrigger={({ disabled, onClick }) => (
              <DropdownMenuItem
                closeOnClick={false}
                disabled={disabled}
                onClick={onClick}
              >
                <ArrowLeftRightIcon aria-hidden="true" />
                {t("transferChat.action")}
              </DropdownMenuItem>
            )}
          />
          <AssignQueueAction
            conversation={conversation}
            key={`queue-${conversation.id}`}
            renderTrigger={({ disabled, onClick }) => (
              <DropdownMenuItem
                closeOnClick={false}
                disabled={disabled}
                onClick={onClick}
              >
                <UsersIcon aria-hidden="true" />
                {t("assignQueue.action")}
              </DropdownMenuItem>
            )}
          />
          <PostponeChatAction
            conversation={conversation}
            key={`postpone-${conversation.id}`}
          />
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {conversation.followed ? (
          <DropdownMenuItem
            disabled={isRemovingFollowUp}
            onClick={() => removeFollowUpFn()}
          >
            <StarOffIcon />
            {t("actions.removeFromFollowUp")}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            disabled={isFollowingUp}
            onClick={() => followUpFn()}
          >
            <StarIcon className="fill-yellow-400 text-yellow-400" />
            {t("actions.markAsFollowUp")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled={isMarkingUnread} onClick={() => unreadFn()}>
          <MailIcon />
          {t("actions.markAsUnread")}
        </DropdownMenuItem>
        {conversation.archivedAt ? (
          <DropdownMenuItem
            disabled={isUnarchiving}
            onClick={() => unarchiveFn({ ids: [conversation.id] })}
          >
            <ArchiveXIcon />
            {t("actions.unarchive")}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            disabled={isArchiving}
            onClick={() => archiveFn({ ids: [conversation.id] })}
          >
            <ArchiveIcon />
            {t("actions.archive")}
          </DropdownMenuItem>
        )}
        {conversation.contact?.blockedAt ? (
          <DropdownMenuItem onClick={() => unblockContactFn()}>
            <UserLockIcon />
            {t("actions.unblockContact")}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            disabled={isBlockingContact}
            onClick={() => blockContactFn()}
          >
            <UserLockIcon />
            {t("actions.blockContact")}
          </DropdownMenuItem>
        )}

        <DeleteContactDialog
          ids={[conversation.contact?.id || ""]}
          onSuccess={() => {
            deleteConversation(conversation.id)
          }}
          trigger={
            <DropdownMenuItem
              closeOnClick={false}
              onClick={(e) => e.preventDefault()}
            >
              <TrashIcon className="text-destructive" />
              {t("actions.deleteContact")}
            </DropdownMenuItem>
          }
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
