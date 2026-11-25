"use client"

import { Avatar, AvatarFallback } from "@chatbotx.io/ui/components/ui/avatar"
import { Button } from "@chatbotx.io/ui/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chatbotx.io/ui/components/ui/dialog"
import { Input } from "@chatbotx.io/ui/components/ui/input"
import {
  RadioGroup,
  RadioGroupItem,
} from "@chatbotx.io/ui/components/ui/radio-group"
import { Loader2Icon, SearchIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { type ReactNode, useId, useRef, useState } from "react"
import { toast } from "sonner"
import { useChatStore } from "@/features/chat/store/chat-store-provider"
import { authClient } from "@/lib/auth/auth-client"
import { listTransferAdvisorsAction } from "../actions/list-transfer-advisors.action"
import { transferConversationAction } from "../actions/transfer-conversation.action"
import type { TransferAdvisor } from "../schema/action"
import type { ListConversationItemResource } from "../schema/resource"

const WHITESPACE = /\s+/

export function TransferChatAction({
  conversation,
  renderTrigger,
}: {
  conversation: ListConversationItemResource
  renderTrigger: (props: {
    onClick: () => void
    disabled: boolean
  }) => ReactNode
}) {
  const t = useTranslations("transferChat")
  const { data: session } = authClient.useSession()
  const {
    applyConversationAssignment,
    reconcileConversationMembership,
    refreshConversationSummary,
    refreshConversationAssignment,
  } = useChatStore((state) => state)
  const { executeAsync: listAdvisors } = useAction(
    listTransferAdvisorsAction.bind(null, conversation.workspaceId),
  )
  const { executeAsync: transfer, isPending } = useAction(
    transferConversationAction.bind(null, conversation.workspaceId),
  )
  const [open, setOpen] = useState(false)
  const [advisors, setAdvisors] = useState<TransferAdvisor[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [search, setSearch] = useState("")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  const submitting = useRef(false)
  const groupId = useId()
  const currentUserId = session?.user.id
  const isMine = Boolean(
    currentUserId && conversation.assignedUserId === currentUserId,
  )
  const selected = advisors?.find((advisor) => advisor.userId === selectedId)
  const filtered = advisors?.filter((advisor) =>
    advisor.name
      .toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase()),
  )

  const load = async () => {
    const sequence = ++request.current
    setAdvisors(null)
    setLoadFailed(false)
    try {
      const result = await listAdvisors()
      if (sequence !== request.current) {
        return
      }
      if (!result?.data || result.serverError || result.validationErrors) {
        setLoadFailed(true)
        return
      }
      setAdvisors(result.data)
    } catch {
      if (sequence === request.current) {
        setLoadFailed(true)
      }
    }
  }

  const confirm = async () => {
    if (!(selected && currentUserId && isMine) || submitting.current) {
      return
    }
    submitting.current = true
    try {
      const result = await transfer({
        conversationId: conversation.id,
        recipientUserId: selected.userId,
      })
      if (!result?.data || result.serverError || result.validationErrors) {
        toast.error(t("transferFailed"))
        refreshConversationAssignment(
          conversation.workspaceId,
          conversation.id,
        ).catch(() => undefined)
        return
      }
      applyConversationAssignment({
        conversationIds: [conversation.id],
        assignedUserId: selected.userId,
        assignedInboxTeamId: null,
        assignedBy: currentUserId,
        currentUserId,
        assignmentKind: "transfer",
      })
      refreshConversationSummary(conversation.workspaceId)
      reconcileConversationMembership(conversation.workspaceId, [
        conversation.id,
      ]).catch(() => undefined)
      setOpen(false)
      toast.success(t("successTitle", { advisor: selected.name }), {
        description: t("successDescription", { advisor: selected.name }),
      })
    } catch {
      toast.error(t("transferFailed"))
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
        if (!nextOpen) {
          request.current++
        }
        setOpen(nextOpen)
      }}
      open={open}
    >
      {renderTrigger({
        disabled: !isMine || isPending,
        onClick: () => {
          if (!isMine || submitting.current) {
            return
          }
          setSearch("")
          setSelectedId(null)
          setOpen(true)
          load()
        },
      })}
      <DialogContent
        className="rounded-2xl p-6 sm:max-w-md"
        initialFocus={searchRef}
        showCloseButton={false}
      >
        <DialogHeader>
          <DialogTitle className="font-semibold text-lg">
            {t("title")}
          </DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label={t("search")}
            className="ps-9"
            disabled={isPending}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("search")}
            ref={searchRef}
            value={search}
          />
        </div>
        <div
          aria-busy={advisors === null && !loadFailed}
          className="max-h-72 overflow-y-auto"
        >
          {loadFailed && (
            <div className="space-y-2 py-4 text-sm" role="alert">
              <p>{t("loadFailed")}</p>
              <Button onClick={load} type="button" variant="outline">
                {t("retry")}
              </Button>
            </div>
          )}
          {!loadFailed && advisors === null && (
            <p className="py-4 text-muted-foreground text-sm" role="status">
              {t("loading")}
            </p>
          )}
          {!loadFailed && advisors !== null && Boolean(filtered?.length) && (
            <RadioGroup
              aria-label={t("advisors")}
              disabled={isPending}
              onValueChange={(value) => setSelectedId(value as string)}
              value={selectedId ?? ""}
            >
              {filtered?.map((advisor, index) => (
                <label
                  className="flex cursor-pointer items-center gap-3 rounded-lg border border-border p-3 has-data-checked:border-primary has-data-checked:bg-primary/5"
                  htmlFor={`${groupId}-${index}`}
                  key={advisor.userId}
                >
                  <Avatar>
                    <AvatarFallback className="text-xs">
                      {advisor.name
                        .trim()
                        .split(WHITESPACE)
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((part) => part[0]?.toUpperCase())
                        .join("")}
                    </AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-sm">
                      {advisor.name}
                    </span>
                    <span className="block text-muted-foreground text-xs">
                      {t("chatCount", { count: advisor.assignedChatCount })}
                    </span>
                  </span>
                  <RadioGroupItem
                    id={`${groupId}-${index}`}
                    value={advisor.userId}
                  />
                </label>
              ))}
            </RadioGroup>
          )}
          {!loadFailed && advisors !== null && !filtered?.length && (
            <p className="py-4 text-muted-foreground text-sm" role="status">
              {t("empty")}
            </p>
          )}
        </div>
        <DialogFooter className="m-0 mt-2 rounded-none border-0 bg-transparent p-0">
          <Button
            disabled={isPending}
            onClick={() => {
              if (submitting.current) {
                return
              }
              request.current++
              setOpen(false)
            }}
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
            {selected ? t("confirm", { advisor: selected.name }) : t("action")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
