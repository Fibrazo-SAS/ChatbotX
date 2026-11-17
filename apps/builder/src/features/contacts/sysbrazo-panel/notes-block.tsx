"use client"

import { Loader2Icon, PlusIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { useCallback, useEffect, useRef, useState } from "react"
import { client } from "@/lib/orpc/orpc"
import type { SysbrazoNote, SysbrazoNoteOrigin } from "../schema/sysbrazo-notes"
import { formatIsoDisplay } from "./format"
import { PanelSection } from "./panel-section"

const originLabelKey = {
  chat: "notes.chat",
  sysbrazo: "notes.sysbrazo",
} as const

const isOldNote = (createdAt: string | null): boolean => {
  if (!createdAt) {
    return false
  }
  const timestamp = new Date(createdAt).getTime()
  return (
    !Number.isNaN(timestamp) &&
    Date.now() - timestamp > 30 * 24 * 60 * 60 * 1000
  )
}

export const NotesBlock = ({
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
  const [open, setOpen] = useState(false)
  const [origin, setOrigin] = useState<SysbrazoNoteOrigin | undefined>()
  const [notes, setNotes] = useState<SysbrazoNote[]>([])
  const [counts, setCounts] = useState({ all: 0, chat: 0, sysbrazo: 0 })
  const [page, setPage] = useState(1)
  const [lastPage, setLastPage] = useState(1)
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading")
  const [draft, setDraft] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingText, setEditingText] = useState("")
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
  const [actionError, setActionError] = useState<"create" | "update" | null>(
    null,
  )
  const requestSeq = useRef(0)
  const contextSeq = useRef(0)

  const load = useCallback(
    async (nextPage: number, append: boolean) => {
      const seq = ++requestSeq.current
      setStatus("loading")
      try {
        const result =
          await client.contactsAPIs.getSysbrazoNotesAuthenticatedAPI({
            workspaceId,
            contactId,
            conversationId,
            expectedIdentityVersion,
            origin,
            page: nextPage,
          })
        if (requestSeq.current !== seq) {
          return
        }
        if (result) {
          setNotes((current) =>
            append ? [...current, ...result.items] : result.items,
          )
          setCounts(result.counts)
          setLastPage(result.last_page)
        } else {
          setNotes([])
          setCounts({ all: 0, chat: 0, sysbrazo: 0 })
          setLastPage(1)
        }
        setPage(nextPage)
        setStatus("ready")
      } catch {
        if (requestSeq.current === seq) {
          setStatus("error")
        }
      }
    },
    [contactId, conversationId, expectedIdentityVersion, origin, workspaceId],
  )

  useEffect(() => {
    setNotes([])
    setDraft(null)
    setEditingId(null)
    load(1, false).catch(() => undefined)
    return () => {
      requestSeq.current += 1
    }
  }, [load])

  useEffect(
    () => () => {
      contextSeq.current += 1
    },
    [],
  )

  const save = async () => {
    if (!draft?.trim()) {
      return
    }
    setActionError(null)
    const seq = contextSeq.current
    try {
      const result =
        await client.contactsAPIs.createSysbrazoNoteAuthenticatedAPI({
          workspaceId,
          contactId,
          conversationId,
          expectedIdentityVersion,
          notes: draft,
        })
      if (result && contextSeq.current === seq) {
        setDraft(null)
        load(1, false).catch(() => undefined)
      }
    } catch {
      if (contextSeq.current === seq) {
        setActionError("create")
      }
    }
  }

  const update = async () => {
    if (!(editingId && editingText.trim())) {
      return
    }
    setActionError(null)
    const seq = contextSeq.current
    try {
      await client.contactsAPIs.updateSysbrazoNoteAuthenticatedAPI({
        workspaceId,
        contactId,
        conversationId,
        expectedIdentityVersion,
        noteId: editingId,
        notes: editingText,
      })
      if (contextSeq.current === seq) {
        setEditingId(null)
        load(1, false).catch(() => undefined)
      }
    } catch {
      if (contextSeq.current === seq) {
        setActionError("update")
      }
    }
  }

  const filter = (value: SysbrazoNoteOrigin | undefined, count: number) => (
    <button
      className={`flex min-w-0 flex-1 items-center justify-center rounded-full border px-3.5 py-1.5 text-xs leading-none ${origin === value ? "border-primary/40 bg-primary/10 text-primary dark:border-primary/40 dark:bg-primary/10 dark:text-primary" : "border-border bg-card text-foreground dark:border-border dark:bg-card dark:text-muted-foreground"}`}
      onClick={() => setOrigin(value)}
      type="button"
    >
      {value === undefined ? t("notes.all") : t(originLabelKey[value])} {count}
    </button>
  )

  return (
    <PanelSection
      actions={
        <button
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 font-medium text-[12.5px] text-primary-foreground transition-colors hover:bg-primary/90"
          onClick={() => {
            setOpen(true)
            setDraft("")
          }}
          type="button"
        >
          <PlusIcon aria-hidden="true" className="size-3.5" strokeWidth={2.3} />
          {t("notes.new")}
        </button>
      }
      onOpenChange={setOpen}
      open={open}
      title={t("notes.title", { count: counts.all })}
    >
      <div>
        {draft !== null && (
          <div className="mb-3 flex flex-col gap-2">
            <textarea
              autoFocus
              className="min-h-20 w-full resize-none rounded-lg border border-border bg-card px-3 py-2 text-[13px] text-card-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary"
              maxLength={2000}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={t("notes.placeholder")}
              value={draft}
            />
            <div className="flex justify-end gap-2">
              <button
                className="rounded-lg border border-border px-3 py-1 font-medium text-[12px] text-muted-foreground transition-colors hover:bg-muted/40"
                onClick={() => setDraft(null)}
                type="button"
              >
                {t("notes.cancel")}
              </button>
              <button
                className="rounded-lg bg-primary px-3 py-1 font-medium text-[12px] text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
                onClick={() => save().catch(() => undefined)}
                type="button"
              >
                {t("notes.save")}
              </button>
            </div>
            {actionError === "create" && (
              <p className="text-destructive text-xs dark:text-destructive">
                {t("notes.saveError")}
              </p>
            )}
          </div>
        )}
        <div className="mb-2 flex w-full items-center justify-evenly gap-2">
          {filter(undefined, counts.all)}
          {filter("chat", counts.chat)}
          {filter("sysbrazo", counts.sysbrazo)}
        </div>
        {status === "loading" && notes.length === 0 && (
          <Loader2Icon className="mx-auto my-4 size-4 animate-spin" />
        )}
        {status === "error" && (
          <div className="flex items-center justify-between text-sm">
            <span>{t("notes.error")}</span>
            <button
              className="underline"
              onClick={() => load(1, false).catch(() => undefined)}
              type="button"
            >
              {t("notes.retry")}
            </button>
          </div>
        )}
        {status === "ready" && notes.length === 0 && (
          <div className="py-1 text-center">
            <p className="font-medium text-[13.5px] text-card-foreground">
              {t("notes.empty")}
            </p>
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              {t("notes.emptyHint")}
            </p>
          </div>
        )}
        <div className="space-y-2">
          {notes.map((note) => {
            const isExpanded = expandedIds.has(note.id)
            const isOld = isOldNote(note.created_at)
            const isExpired = note.edit_deadline
              ? new Date(note.edit_deadline).getTime() <= Date.now()
              : false
            const canExpand = note.notes.length > 100
            return (
              <article
                className="rounded-lg border border-border bg-muted/40 p-2.5 text-[13px]"
                key={note.id}
              >
                {editingId === note.id ? (
                  <textarea
                    className="min-h-16 w-full resize-none rounded-lg border border-border bg-card px-3 py-2 text-[13px] text-card-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary"
                    maxLength={2000}
                    onChange={(event) => setEditingText(event.target.value)}
                    value={editingText}
                  />
                ) : (
                  <p
                    className={`whitespace-pre-wrap ${isExpanded ? "" : "line-clamp-2"} ${isOld ? "text-muted-foreground" : "text-card-foreground"}`}
                  >
                    {note.notes}
                  </p>
                )}
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                  <span>{note.author}</span>
                  <span>·</span>
                  <span>{formatIsoDisplay(note.created_at)}</span>
                  <span className="rounded-full border border-border px-1.5 py-0.5">
                    {t(originLabelKey[note.origin])}
                  </span>
                  {isOld && (
                    <span className="rounded-full bg-muted px-2 py-0.5 font-semibold uppercase dark:bg-muted dark:text-muted-foreground">
                      {t("notes.ancient")}
                    </span>
                  )}
                  {note.edited && <span>{t("notes.edited")}</span>}
                </div>
                <div className="mt-1 flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-muted-foreground text-xs dark:text-muted-foreground">
                  {isExpanded &&
                    note.origin === "chat" &&
                    !note.editable &&
                    isExpired && <span>{t("notes.editClosed")}</span>}
                  {isExpanded &&
                    note.origin === "chat" &&
                    !note.editable &&
                    !isExpired && <span>{t("notes.readOnly")}</span>}
                  {canExpand && (
                    <button
                      className="font-medium underline"
                      onClick={() =>
                        setExpandedIds((current) => {
                          const next = new Set(current)
                          if (next.has(note.id)) {
                            next.delete(note.id)
                          } else {
                            next.add(note.id)
                          }
                          return next
                        })
                      }
                      type="button"
                    >
                      {t(isExpanded ? "notes.close" : "notes.expand")}
                    </button>
                  )}
                  {note.editable && editingId !== note.id && (
                    <button
                      className="font-medium underline"
                      onClick={() => {
                        setActionError(null)
                        setEditingId(note.id)
                        setEditingText(note.notes)
                      }}
                      type="button"
                    >
                      {t("notes.edit")}
                    </button>
                  )}
                  {editingId === note.id && (
                    <>
                      <button
                        className="font-medium underline"
                        onClick={() => setEditingId(null)}
                        type="button"
                      >
                        {t("notes.cancel")}
                      </button>
                      <button
                        className="font-medium underline"
                        onClick={() => update().catch(() => undefined)}
                        type="button"
                      >
                        {t("notes.saveChanges")}
                      </button>
                    </>
                  )}
                </div>
                {editingId === note.id && actionError === "update" && (
                  <p className="mt-2 text-destructive text-xs dark:text-destructive">
                    {t("notes.updateError")}
                  </p>
                )}
              </article>
            )
          })}
        </div>
        {page < lastPage && (
          <button
            className="mt-3 w-full rounded-lg border border-border px-3 py-1.5 font-medium text-foreground text-xs transition-colors hover:bg-muted/35 dark:border-border dark:text-foreground dark:hover:bg-muted"
            onClick={() => load(page + 1, true).catch(() => undefined)}
            type="button"
          >
            {t("notes.more")}
          </button>
        )}
      </div>
    </PanelSection>
  )
}
