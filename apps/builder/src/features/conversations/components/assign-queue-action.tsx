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
import {
  RadioGroup,
  RadioGroupItem,
} from "@chatbotx.io/ui/components/ui/radio-group"
import { Loader2Icon } from "lucide-react"
import { useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { type ReactNode, useId, useRef, useState } from "react"
import { toast } from "sonner"
import { useChatStore } from "@/features/chat/store/chat-store-provider"
import { useContactAssigneeOptions } from "@/features/users/provider/user-hook"
import { authClient } from "@/lib/auth/auth-client"
import { assignConversationQueueAction } from "../actions/assign-conversation-queue.action"
import type { ListConversationItemResource } from "../schema/resource"

export function AssignQueueAction({
  conversation,
  renderTrigger,
}: {
  conversation: ListConversationItemResource
  renderTrigger: (props: {
    onClick: () => void
    disabled: boolean
  }) => ReactNode
}) {
  const t = useTranslations("assignQueue")
  const { data: session } = authClient.useSession()
  const options = useContactAssigneeOptions({ autoGroup: false })
  const {
    applyConversationAssignment,
    refreshConversationSummary,
    refreshConversationAssignment,
    reconcileConversationMembership,
  } = useChatStore((state) => state)
  const { executeAsync, isPending } = useAction(
    assignConversationQueueAction.bind(null, conversation.workspaceId),
  )

  const [open, setOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const submitting = useRef(false)
  const groupId = useId()

  const queues = options.filter((option) => option.value.startsWith("t_"))
  const selected = queues.find((queue) => queue.value === selectedId)
  const currentUserId = session?.user.id
  const isMine = Boolean(
    currentUserId && conversation.assignedUserId === currentUserId,
  )
  const disabled = !isMine || isPending

  const confirm = async () => {
    if (!(selected && currentUserId) || disabled || submitting.current) {
      return
    }
    submitting.current = true
    const inboxTeamId = selected.value.slice(2)
    try {
      const result = await executeAsync({
        conversationId: conversation.id,
        inboxTeamId,
        expectedAssignedUserId: conversation.assignedUserId,
        expectedAssignedInboxTeamId: conversation.assignedInboxTeamId,
      })
      if (!(result?.data && !(result.serverError || result.validationErrors))) {
        toast.error(t("failed"))
        refreshConversationAssignment(
          conversation.workspaceId,
          conversation.id,
        ).catch(() => undefined)
        return
      }
      applyConversationAssignment({
        conversationIds: [conversation.id],
        assignedUserId: null,
        assignedInboxTeamId: inboxTeamId,
        assignedBy: currentUserId,
        currentUserId,
        assignmentKind: "queue",
      })
      refreshConversationSummary(conversation.workspaceId)
      reconcileConversationMembership(conversation.workspaceId, [
        conversation.id,
      ]).catch(() => undefined)
      setOpen(false)
      toast.success(t("successTitle"), {
        description: t("successDescription", { queue: selected.label }),
      })
    } catch {
      toast.error(t("failed"))
    } finally {
      submitting.current = false
    }
  }

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (submitting.current) {
          return
        }
        setOpen(nextOpen)
        if (!nextOpen) {
          setSelectedId(null)
        }
      }}
      open={open}
    >
      {renderTrigger({
        disabled,
        onClick: () => {
          if (disabled || submitting.current) {
            return
          }
          setSelectedId(null)
          setOpen(true)
        },
      })}
      <DialogContent className="rounded-2xl p-6 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-semibold text-lg">
            {t("title")}
          </DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        {queues.length === 0 ? (
          <p className="py-4 text-muted-foreground text-sm" role="status">
            {t("empty")}
          </p>
        ) : (
          <RadioGroup
            aria-label={t("title")}
            disabled={isPending}
            onValueChange={(value) => setSelectedId(value as string)}
            value={selectedId ?? ""}
          >
            {queues.map((queue, index) => (
              <label
                className="flex cursor-pointer items-center gap-3 rounded-lg border border-border p-3 has-data-checked:border-primary has-data-checked:bg-primary/5"
                htmlFor={`${groupId}-${index}`}
                key={queue.value}
              >
                <span className="min-w-0 flex-1 truncate font-medium text-sm">
                  {queue.label}
                </span>
                <RadioGroupItem
                  id={`${groupId}-${index}`}
                  value={queue.value}
                />
              </label>
            ))}
          </RadioGroup>
        )}

        <DialogFooter className="m-0 mt-2 rounded-none border-0 bg-transparent p-0">
          <Button
            disabled={isPending}
            onClick={() => setOpen(false)}
            type="button"
            variant="outline"
          >
            {t("cancel")}
          </Button>
          <Button
            disabled={!(selected && isMine) || isPending}
            onClick={confirm}
            type="button"
          >
            {isPending && (
              <Loader2Icon aria-hidden="true" className="size-4 animate-spin" />
            )}
            {selected ? t("confirm", { queue: selected.label }) : t("action")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
