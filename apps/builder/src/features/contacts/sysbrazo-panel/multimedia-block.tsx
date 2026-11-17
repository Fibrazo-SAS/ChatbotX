"use client"

import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from "@chatbotx.io/ui/components/ui/dialog"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  FileIcon,
  Loader2Icon,
  MessageSquareIcon,
  RotateCcwIcon,
  SendHorizonalIcon,
  Trash2Icon,
} from "lucide-react"
import { useTranslations } from "next-intl"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { useChatStore } from "@/features/chat/store/chat-store-provider"
import { client } from "@/lib/orpc/orpc"
import { PanelSection } from "./panel-section"

type Status = "error" | "loading" | "ready"
type Mode = "active" | "trash"
type SenderFilter = "all" | "client" | "team"

type MultimediaItem = {
  id: string
  attachmentId: string
  attachmentCreatedAt: Date
  conversationId: string
  messageCreatedAt: Date
  messageId: string
  readAt: Date | null
  attachment: {
    fileType: string
    mimeType: string
    name: string | null
    size: number
  }
  message: {
    senderType: string
    text: string | null
  }
}

const senderLabelKey = {
  api: "multimedia.sender.team",
  bot: "multimedia.sender.bot",
  contact: "multimedia.sender.client",
  system: "multimedia.sender.team",
  user: "multimedia.sender.advisor",
} as const

const resolveSenderLabelKey = (
  senderType: string,
): (typeof senderLabelKey)[keyof typeof senderLabelKey] =>
  senderLabelKey[senderType as keyof typeof senderLabelKey] ??
  senderLabelKey.system

const isImage = (item: MultimediaItem) => item.attachment.fileType === "image"

const senderFilterMatches = (item: MultimediaItem, filter: SenderFilter) =>
  filter === "all" ||
  (filter === "client"
    ? item.message.senderType === "contact"
    : item.message.senderType !== "contact")

const formatAttachmentDate = (value: Date | string) =>
  new Intl.DateTimeFormat("es-CO", {
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(value))

export const MultimediaBlock = ({
  workspaceId,
  contactId,
  conversationId,
  expectedIdentityVersion,
}: {
  workspaceId: string
  contactId: string
  conversationId: string
  expectedIdentityVersion: string
}) => {
  const t = useTranslations("sysbrazoPanel")
  const tGlobal = useTranslations()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<Mode>("active")
  const [status, setStatus] = useState<Status>("loading")
  const [items, setItems] = useState<MultimediaItem[]>([])
  const [counts, setCounts] = useState({ active: 0, deleted: 0 })
  const [contextStatus, setContextStatus] = useState<
    "active" | "expired" | "missing" | null
  >(null)
  const [viewer, setViewer] = useState<{
    itemId: string
    url: string
  } | null>(null)
  const [nextCursor, setNextCursor] = useState<{
    createdAt: Date
    id: string
  } | null>(null)
  const [typeFilter, setTypeFilter] = useState<"all" | "file" | "image">("all")
  const [senderFilter, setSenderFilter] = useState<SenderFilter>("all")
  const setActiveConversationId = useChatStore(
    (state) => state.setActiveConversationId,
  )
  const setComposerDraftFiles = useChatStore(
    (state) => state.setComposerDraftFiles,
  )
  const composerDraftFiles = useChatStore((state) => state.composerDraftFiles)
  const composerDraftFilesRef = useRef(composerDraftFiles)
  composerDraftFilesRef.current = composerDraftFiles
  const stagedFilesRef = useRef<File[] | null>(null)
  // Files staged from client A must not be sendable after the conversation
  // switches to client B. The panel remounts this block per identity version,
  // so unmounting is exactly the moment to drop them.
  useEffect(
    () => () => {
      const staged = stagedFilesRef.current
      if (!staged) {
        return
      }
      stagedFilesRef.current = null
      const current = composerDraftFilesRef.current
      const stillStaged =
        current.length === staged.length &&
        current.every((file, index) => file === staged[index])
      if (stillStaged) {
        setComposerDraftFiles([])
      }
    },
    [setComposerDraftFiles],
  )
  const latestAttachmentEventKey = useChatStore((state) => {
    const latest = state.messages.at(-1)
    return latest?.conversationId === conversationId &&
      (latest.attachments?.length ?? 0) > 0
      ? `${latest.id}:${String(latest.createdAt)}`
      : null
  })
  const requestSeq = useRef(0)
  const contextSeq = useRef(0)

  useEffect(
    () => () => {
      contextSeq.current += 1
    },
    [],
  )

  useEffect(() => {
    setMode("active")
    setSenderFilter("all")
    setTypeFilter("all")
    setItems([])
    setNextCursor(null)
  }, [])

  const load = useCallback(
    async (append = false, cursor?: { createdAt: Date; id: string } | null) => {
      const seq = ++requestSeq.current
      setStatus("loading")
      try {
        const result =
          mode === "active"
            ? await client.contactsAPIs.getSysbrazoMultimediaAuthenticatedAPI({
                workspaceId,
                contactId,
                conversationId,
                expectedIdentityVersion,
                limit: 5,
                cursor: append ? (cursor ?? undefined) : undefined,
              })
            : await client.contactsAPIs.getDeletedSysbrazoMultimediaAuthenticatedAPI(
                {
                  workspaceId,
                  contactId,
                  conversationId,
                  expectedIdentityVersion,
                },
              )
        if (requestSeq.current !== seq) {
          return
        }
        setItems((current) =>
          append ? [...current, ...result.data] : result.data,
        )
        setCounts(result.counts)
        setContextStatus(result.contextStatus)
        setNextCursor(result.nextCursor)
        setStatus("ready")
      } catch {
        if (requestSeq.current === seq) {
          setStatus("error")
        }
      }
    },
    [workspaceId, contactId, conversationId, expectedIdentityVersion, mode],
  )

  useEffect(() => {
    load().catch(() => undefined)
    return () => {
      requestSeq.current += 1
    }
  }, [load])

  // The chat store is fed by the workspace realtime subscription. Refresh only
  // when its active conversation receives an attachment, preserving the current
  // view/filter state rather than subscribing a second socket from this panel.
  useEffect(() => {
    if (latestAttachmentEventKey && open) {
      load().catch(() => undefined)
    }
  }, [latestAttachmentEventKey, load, open])

  const filteredItems = useMemo(
    () =>
      items.filter(
        (item) =>
          (typeFilter === "all" || item.attachment.fileType === typeFilter) &&
          senderFilterMatches(item, senderFilter),
      ),
    [items, senderFilter, typeFilter],
  )
  const senderCounts = useMemo(
    () => ({
      client: items.filter((item) => item.message.senderType === "contact")
        .length,
      team: items.filter((item) => item.message.senderType !== "contact")
        .length,
    }),
    [items],
  )
  const typeCounts = useMemo(
    () => ({
      image: items.filter(isImage).length,
      file: items.filter((item) => !isImage(item)).length,
    }),
    [items],
  )
  const viewerIndex = viewer
    ? filteredItems.findIndex((item) => item.id === viewer.itemId)
    : -1
  const viewerItem = viewerIndex >= 0 ? filteredItems[viewerIndex] : null

  const markRead = useCallback(
    async (multimediaId: string) => {
      const seq = contextSeq.current
      await client.contactsAPIs.markSysbrazoMultimediaReadAuthenticatedAPI({
        workspaceId,
        contactId,
        conversationId,
        expectedIdentityVersion,
        multimediaId,
      })
      if (contextSeq.current !== seq) {
        return false
      }
      setItems((current) =>
        current.map((item) =>
          item.id === multimediaId ? { ...item, readAt: new Date() } : item,
        ),
      )
      return true
    },
    [workspaceId, contactId, conversationId, expectedIdentityVersion],
  )

  const openDownload = useCallback(
    async (item: MultimediaItem) => {
      const seq = contextSeq.current
      try {
        if (!(await markRead(item.id)) || contextSeq.current !== seq) {
          return
        }
        const { downloadUrl } =
          await client.contactsAPIs.getSysbrazoMultimediaDownloadAuthenticatedAPI(
            {
              workspaceId,
              contactId,
              conversationId,
              expectedIdentityVersion,
              multimediaId: item.id,
            },
          )
        if (contextSeq.current === seq) {
          window.open(downloadUrl, "_blank", "noopener,noreferrer")
        }
      } catch {
        if (contextSeq.current === seq) {
          toast.error(t("multimedia.downloadError"))
        }
      }
    },
    [
      workspaceId,
      contactId,
      conversationId,
      expectedIdentityVersion,
      markRead,
      t,
    ],
  )

  const openViewer = useCallback(
    async (item: MultimediaItem) => {
      const seq = contextSeq.current
      try {
        if (!(await markRead(item.id)) || contextSeq.current !== seq) {
          return
        }
        const { downloadUrl } =
          await client.contactsAPIs.getSysbrazoMultimediaDownloadAuthenticatedAPI(
            {
              workspaceId,
              contactId,
              conversationId,
              expectedIdentityVersion,
              multimediaId: item.id,
            },
          )
        if (contextSeq.current === seq) {
          setViewer({ itemId: item.id, url: downloadUrl })
        }
      } catch {
        if (contextSeq.current === seq) {
          toast.error(t("multimedia.downloadError"))
        }
      }
    },
    [
      workspaceId,
      contactId,
      conversationId,
      expectedIdentityVersion,
      markRead,
      t,
    ],
  )

  const stageResend = useCallback(
    async (item: MultimediaItem) => {
      const seq = contextSeq.current
      try {
        const { downloadUrl } =
          await client.contactsAPIs.getSysbrazoMultimediaDownloadAuthenticatedAPI(
            {
              workspaceId,
              contactId,
              conversationId,
              expectedIdentityVersion,
              multimediaId: item.id,
            },
          )
        if (contextSeq.current !== seq) {
          return
        }
        const response = await fetch(downloadUrl)
        if (!response.ok) {
          throw new Error("Unable to retrieve multimedia file")
        }
        const file = new File(
          [await response.blob()],
          item.attachment.name ?? "attachment",
          { type: item.attachment.mimeType },
        )
        if (contextSeq.current === seq) {
          stagedFilesRef.current = [file]
          setComposerDraftFiles([file])
          toast.success(t("multimedia.resendStaged"))
        }
      } catch {
        if (contextSeq.current === seq) {
          toast.error(t("multimedia.updateError"))
        }
      }
    },
    [
      workspaceId,
      contactId,
      conversationId,
      expectedIdentityVersion,
      setComposerDraftFiles,
      t,
    ],
  )

  const changeState = useCallback(
    async (
      item: MultimediaItem,
      action: "delete" | "restore" | "permanent",
    ) => {
      const seq = contextSeq.current
      try {
        if (action === "delete") {
          await client.contactsAPIs.deleteSysbrazoMultimediaAuthenticatedAPI({
            workspaceId,
            contactId,
            conversationId,
            expectedIdentityVersion,
            multimediaId: item.id,
          })
        } else if (action === "restore") {
          await client.contactsAPIs.restoreSysbrazoMultimediaAuthenticatedAPI({
            workspaceId,
            contactId,
            conversationId,
            expectedIdentityVersion,
            multimediaId: item.id,
          })
        } else {
          await client.contactsAPIs.permanentlyDeleteSysbrazoMultimediaAuthenticatedAPI(
            {
              workspaceId,
              contactId,
              conversationId,
              expectedIdentityVersion,
              multimediaId: item.id,
            },
          )
        }
        if (contextSeq.current === seq) {
          await load()
        }
      } catch {
        if (contextSeq.current === seq) {
          toast.error(t("multimedia.updateError"))
        }
      }
    },
    [workspaceId, contactId, conversationId, expectedIdentityVersion, load, t],
  )

  // La card solo existe con el documento del cliente confirmado (#15468):
  // sin contexto activo no se renderiza nada (la confirmación vive en la
  // card "Confirmar documento" del panel). Mientras carga, tampoco aparece,
  // para que nunca se muestre contenido de un cliente no confirmado.
  if (contextStatus !== "active") {
    return null
  }

  return (
    <>
      <PanelSection
        actions={
          <span className="rounded-full border border-border bg-card px-2.5 py-0.5 font-medium text-[12px] text-card-foreground tabular-nums">
            {t("multimedia.count", { count: counts.active })}
          </span>
        }
        onOpenChange={setOpen}
        open={open}
        title={t("multimedia.title")}
      >
        {contextStatus === "active" ? (
          <>
            <div className="space-y-4 py-5">
              <div className="flex flex-wrap gap-2.5">
                {(
                  [
                    ["all", t("multimedia.filters.all"), counts.active],
                    [
                      "client",
                      t("multimedia.sender.client"),
                      senderCounts.client,
                    ],
                    ["team", t("multimedia.sender.team"), senderCounts.team],
                  ] as const
                ).map(([filter, label, count]) => (
                  <button
                    className={`rounded-full border px-3.5 py-2 font-medium text-xs transition-colors ${senderFilter === filter ? "border-primary/50 bg-primary/10 text-foreground" : "border-border bg-card text-muted-foreground hover:bg-muted"}`}
                    key={filter}
                    onClick={() => setSenderFilter(filter)}
                    type="button"
                  >
                    {label} <strong>{count}</strong>
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2.5">
                {(
                  [
                    ["all", t("multimedia.filters.all"), counts.active],
                    ["image", t("multimedia.filters.images"), typeCounts.image],
                    [
                      "file",
                      t("multimedia.filters.documents"),
                      typeCounts.file,
                    ],
                  ] as const
                ).map(([filter, label, count]) => (
                  <button
                    className={`rounded-full border px-3.5 py-2 font-medium text-xs transition-colors ${typeFilter === filter ? "border-primary/50 bg-primary/10 text-foreground" : "border-border bg-card text-muted-foreground hover:bg-muted"}`}
                    key={filter}
                    onClick={() => setTypeFilter(filter)}
                    type="button"
                  >
                    {label} <strong>{count}</strong>
                  </button>
                ))}
              </div>
              <button
                className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${mode === "trash" ? "border-border bg-card font-semibold text-foreground" : "border-transparent text-muted-foreground hover:bg-muted"}`}
                onClick={() => setMode(mode === "active" ? "trash" : "active")}
                type="button"
              >
                {t("multimedia.trash", { count: counts.deleted })}
              </button>
            </div>
            {status === "loading" ? (
              <div className="flex items-center gap-2 py-3 text-muted-foreground text-xs dark:text-muted-foreground">
                <Loader2Icon
                  aria-hidden="true"
                  className="size-4 animate-spin"
                />
                {t("multimedia.loading")}
              </div>
            ) : null}
            {status === "error" ? (
              <button
                className="py-3 text-primary text-xs hover:underline dark:text-primary"
                onClick={() => load()}
                type="button"
              >
                {t("multimedia.retry")}
              </button>
            ) : null}
            {status === "ready" && filteredItems.length === 0 ? (
              <div className="py-1 text-center">
                <p className="font-medium text-[13.5px] text-card-foreground">
                  {t("multimedia.empty")}
                </p>
                <p className="mx-auto mt-1 max-w-[270px] text-[12.5px] text-muted-foreground leading-relaxed">
                  {t("multimedia.emptyHint")}
                </p>
              </div>
            ) : null}
            {status === "ready" && filteredItems.length > 0 ? (
              <div className="space-y-3">
                {filteredItems.map((item) => (
                  <div
                    className="rounded-lg border border-border bg-card p-3"
                    key={item.id}
                  >
                    <button
                      aria-label={t("multimedia.open", {
                        name: item.attachment.name ?? t("multimedia.unnamed"),
                      })}
                      className="flex w-full min-w-0 items-start gap-3 text-start"
                      onClick={() => openViewer(item)}
                      type="button"
                    >
                      <span className="flex size-16 shrink-0 items-center justify-center rounded-xl border border-border bg-muted dark:border-border">
                        <FileIcon
                          aria-hidden="true"
                          className={`size-6 ${isImage(item) ? "text-primary" : "text-muted-foreground"}`}
                        />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-foreground text-sm">
                          {item.attachment.name ?? t("multimedia.unnamed")}
                          {!item.readAt && mode === "active" ? (
                            <span
                              aria-hidden="true"
                              className="ms-1 inline-block size-1.5 rounded-full bg-primary/80 dark:bg-primary"
                            />
                          ) : null}
                        </span>
                        <span className="mt-1.5 block text-muted-foreground text-xs">
                          <span
                            className={`me-1 inline-flex rounded-full px-2 py-0.5 font-semibold text-xs ${item.message.senderType === "contact" ? "bg-foreground text-background" : "border border-border bg-muted"}`}
                          >
                            {t(resolveSenderLabelKey(item.message.senderType))}
                          </span>
                          {" · "}
                          {formatAttachmentDate(item.attachmentCreatedAt)}
                        </span>
                        <span className="mt-1 block truncate text-muted-foreground text-xs">
                          {item.attachment.mimeType}
                          {" · "}
                          {t("multimedia.size", { size: item.attachment.size })}
                        </span>
                        {item.message.text ? (
                          <span className="mt-1 block truncate text-muted-foreground text-xs italic">
                            “{item.message.text}”
                          </span>
                        ) : null}
                      </span>
                    </button>
                    <div className="mt-3 flex items-center justify-end gap-1 border-border border-t pt-2 dark:border-border">
                      {mode === "active" ? (
                        <>
                          <button
                            aria-label={t("multimedia.download")}
                            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground dark:text-muted-foreground dark:hover:bg-muted dark:hover:text-foreground"
                            onClick={() => openDownload(item)}
                            type="button"
                          >
                            <DownloadIcon
                              aria-hidden="true"
                              className="size-4"
                            />
                          </button>
                          <button
                            aria-label={t("multimedia.resend")}
                            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground dark:text-muted-foreground dark:hover:bg-muted dark:hover:text-foreground"
                            onClick={() => stageResend(item)}
                            type="button"
                          >
                            <SendHorizonalIcon
                              aria-hidden="true"
                              className="size-4"
                            />
                          </button>
                          <button
                            aria-label={t("multimedia.viewInChat")}
                            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground dark:text-muted-foreground dark:hover:bg-muted dark:hover:text-foreground"
                            onClick={() =>
                              setActiveConversationId(item.conversationId)
                            }
                            type="button"
                          >
                            <MessageSquareIcon
                              aria-hidden="true"
                              className="size-4"
                            />
                          </button>
                          <button
                            aria-label={t("multimedia.delete")}
                            className="rounded-md p-1.5 text-destructive transition-colors hover:bg-destructive/10 hover:text-destructive/80 dark:text-destructive dark:hover:bg-destructive/10 dark:hover:text-destructive/80"
                            onClick={() => changeState(item, "delete")}
                            type="button"
                          >
                            <Trash2Icon aria-hidden="true" className="size-4" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            aria-label={t("multimedia.restore")}
                            className="rounded-md p-1.5 text-primary transition-colors hover:bg-primary/10 dark:text-primary dark:hover:bg-primary/10"
                            onClick={() => changeState(item, "restore")}
                            type="button"
                          >
                            <RotateCcwIcon
                              aria-hidden="true"
                              className="size-4"
                            />
                          </button>
                          <button
                            aria-label={t("multimedia.deletePermanently")}
                            className="rounded-md p-1.5 text-destructive transition-colors hover:bg-destructive/10 hover:text-destructive/80 dark:text-destructive dark:hover:bg-destructive/10 dark:hover:text-destructive/80"
                            onClick={() => changeState(item, "permanent")}
                            type="button"
                          >
                            <Trash2Icon aria-hidden="true" className="size-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
            {status === "ready" && mode === "active" && nextCursor ? (
              <button
                className="mt-3 w-full rounded border border-border py-1.5 text-muted-foreground text-xs hover:bg-muted/35 dark:border-border dark:text-muted-foreground dark:hover:bg-muted"
                onClick={() => load(true, nextCursor)}
                type="button"
              >
                {t("multimedia.loadMore")}
              </button>
            ) : null}
          </>
        ) : null}
      </PanelSection>
      <Dialog
        onOpenChange={(open) => {
          if (!open) {
            setViewer(null)
          }
        }}
        open={Boolean(viewer && viewerItem)}
      >
        <DialogContent
          className="grid h-[min(90vh,900px)] max-w-[calc(100%-2rem)] grid-rows-[auto_1fr_auto] gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-6xl"
          showCloseButton
        >
          {viewer && viewerItem ? (
            <>
              <div className="flex items-center justify-between border-b px-6 py-5">
                <DialogTitle className="truncate pe-4 font-semibold text-lg">
                  {viewerItem.attachment.name ?? t("multimedia.unnamed")}
                </DialogTitle>
                <div className="flex items-center gap-2 text-muted-foreground text-sm">
                  <button
                    aria-label={t("multimedia.open", {
                      name:
                        viewerItem.attachment.name ?? t("multimedia.unnamed"),
                    })}
                    className="rounded-lg border p-2 hover:bg-muted disabled:opacity-40"
                    disabled={viewerIndex <= 0}
                    onClick={() => {
                      const previous = filteredItems[viewerIndex - 1]
                      if (previous) {
                        openViewer(previous).catch(() => undefined)
                      }
                    }}
                    type="button"
                  >
                    <ChevronLeftIcon aria-hidden="true" className="size-5" />
                  </button>
                  <span>
                    {viewerIndex + 1} / {filteredItems.length}
                  </span>
                  <button
                    aria-label={t("multimedia.open", {
                      name:
                        viewerItem.attachment.name ?? t("multimedia.unnamed"),
                    })}
                    className="rounded-lg border p-2 hover:bg-muted disabled:opacity-40"
                    disabled={viewerIndex >= filteredItems.length - 1}
                    onClick={() => {
                      const next = filteredItems[viewerIndex + 1]
                      if (next) {
                        openViewer(next).catch(() => undefined)
                      }
                    }}
                    type="button"
                  >
                    <ChevronRightIcon aria-hidden="true" className="size-5" />
                  </button>
                </div>
              </div>
              <iframe
                className="size-full min-h-0 border-0 bg-muted dark:bg-background"
                src={viewer.url}
                title={viewerItem.attachment.name ?? t("multimedia.unnamed")}
              />
              <DialogFooter className="m-0 rounded-none bg-card px-6 py-4 sm:justify-start">
                <button
                  className="rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground text-sm"
                  onClick={() => openDownload(viewerItem)}
                  type="button"
                >
                  {t("multimedia.download")}
                </button>
                <button
                  className="rounded-lg border px-4 py-2 font-semibold text-sm hover:bg-muted"
                  onClick={() => stageResend(viewerItem)}
                  type="button"
                >
                  {t("multimedia.resend")}
                </button>
                <button
                  className="rounded-lg border px-4 py-2 font-semibold text-sm hover:bg-muted"
                  onClick={() => {
                    setActiveConversationId(viewerItem.conversationId)
                    setViewer(null)
                  }}
                  type="button"
                >
                  {t("multimedia.viewInChat")}
                </button>
                {/* The generic message action cannot validate the active identity yet. */}
                <button
                  className="rounded-lg border border-destructive/30 px-4 py-2 font-semibold text-destructive text-sm hover:bg-destructive/10"
                  disabled
                  type="button"
                >
                  {tGlobal("actions.delete")}
                </button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}
