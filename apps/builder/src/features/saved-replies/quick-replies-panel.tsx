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
import { Fragment, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"
import { useChatStore } from "@/features/chat/store/chat-store-provider"
import { useWorkspaceId } from "@/hooks/routing"
import { authClient } from "@/lib/auth/auth-client"
import { deleteSavedReplyAction } from "./actions/delete-saved-reply.action"
import { useSavedReplyStore } from "./provider/saved-reply-store-context"
import { QuickReplyDeleteDialog } from "./quick-reply-delete-dialog"
import { QuickReplyEditor } from "./quick-reply-editor"
import { QuickReplyPreviewDialog } from "./quick-reply-preview-dialog"
import type { SavedReplyResource } from "./schema/resource"
import { withSlashPrefix } from "./schema/resource"

type ViewState =
  | { type: "list" }
  | { type: "create" }
  | { type: "edit"; item: SavedReplyResource }
type ScopeTab = "all" | "mine" | "team"
type QuickRepliesPanelProps = {
  onStageReply?: (reply: SavedReplyResource) => void
}

const QuickRepliesPanel = ({ onStageReply }: QuickRepliesPanelProps) => {
  const t = useTranslations()
  const workspaceId = useWorkspaceId()
  const { data: session } = authClient.useSession()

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
  const [scopeTab, setScopeTab] = useState<ScopeTab>("all")
  const [view, setView] = useState<ViewState>({ type: "list" })
  const [previewReply, setPreviewReply] = useState<SavedReplyResource | null>(
    null,
  )
  const [deletingReply, setDeletingReply] = useState<SavedReplyResource | null>(
    null,
  )

  useEffect(() => {
    getAllSavedReplies().catch(() => undefined)
  }, [getAllSavedReplies])

  const matchingSavedReplies = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) {
      return savedReplies
    }
    return savedReplies.filter(
      (reply) =>
        (reply.name ?? "").toLowerCase().includes(query) ||
        (reply.shortcut ?? "").toLowerCase().includes(query) ||
        reply.text.toLowerCase().includes(query),
    )
  }, [savedReplies, search])
  const mineReplies = useMemo(
    () =>
      matchingSavedReplies.filter(
        (reply) =>
          reply.scope === "mine" && reply.createdById === session?.user.id,
      ),
    [matchingSavedReplies, session?.user.id],
  )
  const teamReplies = useMemo(
    () => matchingSavedReplies.filter((reply) => reply.scope === "team"),
    [matchingSavedReplies],
  )
  const repliesByScope: Record<ScopeTab, SavedReplyResource[]> = {
    all: matchingSavedReplies,
    mine: mineReplies,
    team: teamReplies,
  }
  const filteredSavedReplies = repliesByScope[scopeTab]
  const scopeLabels = {
    mine: t("quickReplies.mine"),
    team: t("quickReplies.team"),
  }
  const scopeLabelOf = (reply: SavedReplyResource): string => {
    if (reply.scope === "team") {
      return scopeLabels.team
    }
    if (reply.scope === "mine") {
      return scopeLabels.mine
    }
    return t("quickReplies.legacy")
  }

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
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="font-semibold text-base tracking-tight">
            {t("quickReplies.title")}
          </h2>
          <p className="text-muted-foreground text-xs">
            {t("quickReplies.subtitle")}
          </p>
        </div>
        <Button
          disabled={view.type !== "list"}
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
          aria-label={t("quickReplies.searchPlaceholder")}
          disabled={view.type !== "list"}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t("quickReplies.searchPlaceholder")}
          value={search}
        />
        <fieldset
          aria-label={t("quickReplies.scopeFilter")}
          className="mt-3 flex w-fit min-w-0 rounded-lg border-0 bg-muted p-1"
        >
          {(
            [
              {
                key: "all",
                label: t("quickReplies.all"),
                count: matchingSavedReplies.length,
              },
              {
                key: "mine",
                label: t("quickReplies.mine"),
                count: mineReplies.length,
              },
              {
                key: "team",
                label: t("quickReplies.teamFilter"),
                count: teamReplies.length,
              },
            ] as const
          ).map(({ key, label, count }) => (
            <Button
              aria-pressed={scopeTab === key}
              className="h-8 rounded-md px-3 text-xs"
              disabled={view.type !== "list"}
              key={key}
              onClick={() => setScopeTab(key)}
              type="button"
              variant={scopeTab === key ? "secondary" : "ghost"}
            >
              {label} ({count})
            </Button>
          ))}
        </fieldset>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {isLoadingSavedReplies && view.type === "list" ? (
          <div className="flex items-center justify-center py-8">
            <Loader2Icon className="animate-spin" />
          </div>
        ) : null}

        {isLoadingSavedReplies && view.type === "list" ? null : (
          <>
            <Table className="min-w-[44rem]">
              <TableHeader>
                <TableRow>
                  <TableHead>{t("quickReplies.shortcutColumn")}</TableHead>
                  <TableHead>{t("fields.name.label")}</TableHead>
                  <TableHead>{t("quickReplies.messageColumn")}</TableHead>
                  <TableHead>{t("quickReplies.scopeColumn")}</TableHead>
                  <TableHead className="w-28 text-end">
                    {t("actions.actions")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.type === "create" ? (
                  <TableRow>
                    <TableCell className="p-0" colSpan={5}>
                      <QuickReplyEditor
                        onCancel={() => setView({ type: "list" })}
                        onSaved={upsertSavedReply}
                        savedReplies={savedReplies}
                        workspaceId={workspaceId}
                      />
                    </TableCell>
                  </TableRow>
                ) : null}
                {filteredSavedReplies.map((reply) => (
                  <Fragment key={reply.id}>
                    <TableRow>
                      <TableCell className="whitespace-nowrap">
                        <span className="inline-block rounded bg-muted px-2.5 py-1 font-medium text-muted-foreground text-xs">
                          {withSlashPrefix(reply.shortcut) ??
                            t("quickReplies.noShortcut")}
                        </span>
                      </TableCell>
                      <TableCell className="max-w-44 truncate font-medium">
                        {reply.name?.trim() ||
                          withSlashPrefix(reply.shortcut) ||
                          reply.text.slice(0, 40)}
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
                            <span className="ms-1 shrink-0 font-medium text-muted-foreground text-xs">
                              {t("quickReplies.extraText")}
                            </span>
                          ) : null}
                          {reply.imageUrl ? (
                            <ImageIcon
                              aria-hidden="true"
                              className="ms-auto size-4 shrink-0 text-muted-foreground"
                            />
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="inline-flex rounded-full bg-muted px-2.5 py-1 font-medium text-muted-foreground text-xs">
                          {scopeLabelOf(reply)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            className="size-8 rounded bg-muted text-foreground hover:bg-accent"
                            disabled={view.type !== "list"}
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
                            disabled={view.type !== "list"}
                            onClick={() =>
                              setView({ type: "edit", item: reply })
                            }
                            size="icon"
                            title={t("actions.edit")}
                            type="button"
                            variant="ghost"
                          >
                            <Pencil />
                          </Button>
                          <Button
                            className="size-8 rounded bg-destructive/10 text-destructive hover:bg-destructive/15"
                            disabled={view.type !== "list"}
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
                    {view.type === "edit" && editingItem?.id === reply.id ? (
                      <TableRow>
                        <TableCell className="p-0" colSpan={5}>
                          <QuickReplyEditor
                            editing={editingItem}
                            key={editingItem.id}
                            onCancel={() => setView({ type: "list" })}
                            onSaved={upsertSavedReply}
                            savedReplies={savedReplies}
                            workspaceId={workspaceId}
                          />
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                ))}
                {filteredSavedReplies.length === 0 ? (
                  <TableRow>
                    <TableCell
                      className="py-8 text-center text-muted-foreground"
                      colSpan={5}
                    >
                      {t("quickReplies.noResults")}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
            <p
              className="px-4 py-3 text-muted-foreground text-xs"
              role="status"
            >
              {t("quickReplies.showingCount", {
                count: filteredSavedReplies.length,
                total: savedReplies.length,
              })}
            </p>
          </>
        )}
      </div>

      <QuickReplyPreviewDialog
        canUseInChat={Boolean(activeConversationId) && Boolean(onStageReply)}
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
          onStageReply?.(reply)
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
    </div>
  )
}

export { QuickRepliesPanel }
