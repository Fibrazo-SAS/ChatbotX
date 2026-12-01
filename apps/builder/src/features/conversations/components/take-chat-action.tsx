"use client"

import { Button } from "@chatbotx.io/ui/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chatbotx.io/ui/components/ui/dialog"
import { AlertTriangleIcon, Loader2Icon } from "lucide-react"
import { useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { type ReactNode, useRef, useState } from "react"
import { toast } from "sonner"
import { useChatStore } from "@/features/chat/store/chat-store-provider"
import { useContactAssigneeOptions } from "@/features/users/provider/user-hook"
import { authClient } from "@/lib/auth/auth-client"
import { takeConversationAction } from "../actions/take-conversation.action"
import type { ListConversationItemResource } from "../schema/resource"
import {
  resolveConversationAssignment,
  resolveTakeChatIntent,
} from "../utils/assignment"

type TakeChatTrigger = {
  onClick: () => void
  disabled: boolean
  isMine: boolean
  isOther: boolean
  advisorName: string
}

export function TakeChatAction({
  conversation,
  renderTrigger,
}: {
  conversation: ListConversationItemResource
  renderTrigger: (props: TakeChatTrigger) => ReactNode
}) {
  const t = useTranslations("takeChat")
  const { data: session } = authClient.useSession()
  const options = useContactAssigneeOptions({ autoGroup: false })
  const {
    setAssignee,
    refreshConversationSummary,
    refreshConversationAssignment,
    reconcileConversationMembership,
  } = useChatStore((state) => state)
  const [confirmation, setConfirmation] = useState<{
    userId: string
    name: string
  } | null>(null)
  const pending = useRef(false)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const { executeAsync, isPending } = useAction(
    takeConversationAction.bind(null, conversation.workspaceId),
  )

  const userId = session?.user.id
  const assignment = resolveConversationAssignment(conversation, userId)
  const intent = resolveTakeChatIntent(assignment)
  const advisorName =
    options.find(
      (option) => option.value === `u_${conversation.assignedUserId}`,
    )?.label ||
    (conversation.assignedUser?.id === conversation.assignedUserId
      ? conversation.assignedUser?.name
      : null) ||
    t("advisorFallback")
  const contact = conversation.contact?.fullName || t("contactFallback")
  const disabled = !userId || intent === "disabled" || isPending

  const takeChat = async (previousAdvisor?: string) => {
    if (!userId || pending.current || disabled) {
      return
    }
    pending.current = true
    try {
      const result = await executeAsync({
        conversationId: conversation.id,
        expectedAssignedUserId: conversation.assignedUserId,
        expectedAssignedInboxTeamId: conversation.assignedInboxTeamId,
      })
      if (!result || result.serverError || result.validationErrors) {
        toast.error(result?.serverError || t("assignmentChanged"))
        refreshConversationAssignment(conversation.workspaceId, conversation.id)
          .then(() =>
            reconcileConversationMembership(conversation.workspaceId, [
              conversation.id,
            ]),
          )
          .catch(() => undefined)
        return
      }
      setAssignee(`u_${userId}`, conversation.id)
      reconcileConversationMembership(conversation.workspaceId, [
        conversation.id,
      ]).catch(() => undefined)
      refreshConversationSummary(conversation.workspaceId)
      setConfirmation(null)
      toast.success(t("successTitle"), {
        description: previousAdvisor
          ? t("successDescription", { advisor: previousAdvisor, contact })
          : t("successDescriptionNoPrevious", { contact }),
        duration: 6000,
      })
    } catch {
      toast.error(t("assignmentChanged"))
      refreshConversationAssignment(conversation.workspaceId, conversation.id)
        .then(() =>
          reconcileConversationMembership(conversation.workspaceId, [
            conversation.id,
          ]),
        )
        .catch(() => undefined)
    } finally {
      pending.current = false
    }
  }

  const requestTakeChat = () => {
    if (disabled) {
      return
    }
    if (assignment.kind === "another-user") {
      setConfirmation({ userId: assignment.userId, name: advisorName })
      return
    }
    takeChat()
  }

  const confirmTakeChat = () => {
    if (
      !confirmation ||
      assignment.kind !== "another-user" ||
      assignment.userId !== confirmation.userId
    ) {
      setConfirmation(null)
      toast.warning(t("assignmentChanged"))
      refreshConversationAssignment(
        conversation.workspaceId,
        conversation.id,
      ).catch(() => undefined)
      return
    }
    takeChat(confirmation.name)
  }

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!(open || pending.current)) {
          setConfirmation(null)
        }
      }}
      open={confirmation !== null}
    >
      {renderTrigger({
        onClick: requestTakeChat,
        disabled,
        isMine: assignment.kind === "mine",
        isOther: assignment.kind === "another-user",
        advisorName,
      })}
      <DialogContent
        className="rounded-2xl p-6 sm:max-w-md"
        initialFocus={cancelRef}
        showCloseButton={false}
      >
        <DialogHeader>
          <div className="flex items-center gap-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
              <AlertTriangleIcon aria-hidden="true" className="size-4" />
            </span>
            <DialogTitle className="font-semibold text-lg leading-snug">
              {t("dialogTitle", {
                advisor: confirmation?.name ?? advisorName,
              })}
            </DialogTitle>
          </div>
          <DialogDescription className="mt-2 leading-relaxed">
            {t("dialogDescription", {
              advisor: confirmation?.name ?? advisorName,
              contact,
            })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="m-0 mt-2 rounded-none border-0 bg-transparent p-0">
          <Button
            disabled={isPending}
            onClick={() => setConfirmation(null)}
            ref={cancelRef}
            type="button"
            variant="outline"
          >
            {t("cancel")}
          </Button>
          <Button disabled={isPending} onClick={confirmTakeChat} type="button">
            {isPending && (
              <Loader2Icon aria-hidden="true" className="size-4 animate-spin" />
            )}
            {t("confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
