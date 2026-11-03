"use client"

import { Button } from "@chatbotx.io/ui/components/ui/button"
import { Input } from "@chatbotx.io/ui/components/ui/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@chatbotx.io/ui/components/ui/table"
import {
  Eye,
  Image as ImageIcon,
  Loader2Icon,
  Pencil,
  Plus,
  Trash2,
  Zap,
} from "lucide-react"
import { useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { useEffect, useMemo, useState } from "react"
import { toast } from "sonner"
import { useChatStore } from "@/features/chat/store/chat-store-provider"
import { useWorkspaceId } from "@/hooks/routing"
import { deleteSavedReplyAction } from "./actions/delete-saved-reply.action"
import { useSavedReplyStore } from "./provider/saved-reply-store-context"
import { QuickReplyDeleteDialog } from "./quick-reply-delete-dialog"
import { QuickReplyEditor } from "./quick-reply-editor"
import { QuickReplyPreviewDialog } from "./quick-reply-preview-dialog"
import type { SavedReplyResource } from "./schema/resource"
import { withSlashPrefix } from "./schema/resource"
import { useSavedReplyInChat } from "./use-saved-reply-in-chat"

type ViewState =
  | { type: "list" }
  | { type: "create" }
  | { type: "edit"; item: SavedReplyResource }

const QuickRepliesPanel = () => {
  const t = useTranslations()
  const workspaceId = useWorkspaceId()

  const activeConversationId = useChatStore(
    (state) => state.activeConversationId,
  )
  const {
    savedReplies,
    isLoading: isLoadingSavedReplies,
    getAllSavedReplies,
    deleteSavedReply: deleteSavedReplyFromStore,
  } = useSavedReplyStore((state) => state)
  const upsertSavedReply = useSavedReplyStore((state) => state.upsertSavedReply)

  const [search, setSearch] = useState("")
  const [view, setView] = useState<ViewState>({ type: "list" })
  const [previewReply, setPreviewReply] = useState<SavedReplyResource | null>(
    null,
  )
  const [deletingReply, setDeletingReply] = useState<SavedReplyResource | null>(
    null,
  )
  const {
    requestUseInChat,
    confirmUseDialog,
    isSending: isUsingInChat,
  } = useSavedReplyInChat()

  useEffect(() => {
    getAllSavedReplies().catch(() => undefined)
  }, [getAllSavedReplies])

  const filteredSavedReplies = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) {
      return savedReplies
    }
    return savedReplies.filter(
      (reply) =>
        (reply.shortcut ?? "").toLowerCase().includes(query) ||
        reply.text.toLowerCase().includes(query),
    )
  }, [savedReplies, search])

  const { executeAsync: executeDelete, isPending: isDeleting } = useAction(
    deleteSavedReplyAction.bind(null, workspaceId, deletingReply?.id ?? ""),
    {
      onError: ({ error }) => {
        if (error.serverError) {
          toast.error(error.serverError)
        }
      },
    },
  )

  const onConfirmDelete = async () => {
    if (!deletingReply) {
      return
    }
    await executeDelete()
    deleteSavedReplyFromStore(deletingReply.id)
    setDeletingReply(null)
    if (view.type === "edit" && view.item.id === deletingReply.id) {
      setView({ type: "list" })
    }
  }

  const editingItem = view.type === "edit" ? view.item : null

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-background">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="font-bold text-xl tracking-tight">
          {t("quickReplies.title")}
        </h2>
        <Button
          onClick={() => setView({ type: "create" })}
          size="sm"
          type="button"
        >
          <Plus />
          {t("quickReplies.newReply")}
        </Button>
      </div>

      <div className="border-b p-3">
        <Input
          onChange={(event) => setSearch(event.target.value)}
          placeholder={`${t("actions.search")}...`}
          value={search}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {view.type === "create" ? (
          <QuickReplyEditor
            onCancel={() => setView({ type: "list" })}
            onSaved={(item) => {
              upsertSavedReply(item)
            }}
            workspaceId={workspaceId}
          />
        ) : null}
        {view.type === "edit" && editingItem ? (
          <QuickReplyEditor
            editing={editingItem}
            key={editingItem.id}
            onCancel={() => setView({ type: "list" })}
            onSaved={(item) => {
              upsertSavedReply(item)
            }}
            workspaceId={workspaceId}
          />
        ) : null}

        {isLoadingSavedReplies && view.type === "list" ? (
          <div className="flex items-center justify-center py-8">
            <Loader2Icon className="animate-spin" />
          </div>
        ) : null}

        {view.type === "list" && !isLoadingSavedReplies ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("quickReplies.shortcutColumn")}</TableHead>
                <TableHead>{t("quickReplies.messageColumn")}</TableHead>
                <TableHead className="w-28">
                  <span className="sr-only">{t("fields.actions")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredSavedReplies.map((reply) => (
                <TableRow key={reply.id}>
                  <TableCell className="whitespace-nowrap">
                    <span className="inline-block rounded bg-muted px-2.5 py-1 font-medium text-muted-foreground text-xs">
                      {withSlashPrefix(reply.shortcut) ??
                        t("quickReplies.noShortcut")}
                    </span>
                  </TableCell>
                  <TableCell className="max-w-96">
                    <div className="flex items-center gap-2">
                      <Zap
                        aria-hidden="true"
                        className="size-4 shrink-0 text-primary"
                        fill="currentColor"
                      />
                      <span className="truncate">{reply.text}</span>
                      {reply.secondText ? (
                        <span className="ml-1 shrink-0 font-medium text-[11px] text-muted-foreground">
                          {t("quickReplies.extraText")}
                        </span>
                      ) : null}
                      {reply.imageUrl ? (
                        <ImageIcon
                          aria-hidden="true"
                          className="ml-auto size-4 shrink-0 text-muted-foreground"
                        />
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        className="size-8 rounded bg-muted text-foreground hover:bg-accent"
                        onClick={() => setPreviewReply(reply)}
                        size="icon"
                        title={t("actions.view")}
                        type="button"
                        variant="ghost"
                      >
                        <Eye />
                      </Button>
                      <Button
                        className="size-8 rounded bg-primary/10 text-primary hover:bg-primary/15"
                        onClick={() => setView({ type: "edit", item: reply })}
                        size="icon"
                        title={t("actions.edit")}
                        type="button"
                        variant="ghost"
                      >
                        <Pencil />
                      </Button>
                      <Button
                        className="size-8 rounded bg-destructive/10 text-destructive hover:bg-destructive/15"
                        onClick={() => setDeletingReply(reply)}
                        size="icon"
                        title={t("actions.delete")}
                        type="button"
                        variant="ghost"
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
      </div>

      <QuickReplyPreviewDialog
        canUseInChat={Boolean(activeConversationId) && !isUsingInChat}
        onEdit={(reply) => {
          setPreviewReply(null)
          setView({ type: "edit", item: reply })
        }}
        onOpenChange={(open) => {
          if (!open) {
            setPreviewReply(null)
          }
        }}
        onUseInChat={(reply) => {
          setPreviewReply(null)
          requestUseInChat(reply)
        }}
        open={Boolean(previewReply)}
        reply={previewReply}
      />

      <QuickReplyDeleteDialog
        isDeleting={isDeleting}
        onConfirm={onConfirmDelete}
        onOpenChange={(open) => {
          if (!open) {
            setDeletingReply(null)
          }
        }}
        open={Boolean(deletingReply)}
      />

      {confirmUseDialog}
    </div>
  )
}

export { QuickRepliesPanel }
