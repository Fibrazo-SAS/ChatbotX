"use client"

import { Button } from "@chatbotx.io/ui/components/ui/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@chatbotx.io/ui/components/ui/card"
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@chatbotx.io/ui/components/ui/table"
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { useTranslations } from "next-intl"
import { type FormEvent, useId, useState } from "react"

export type QueueTransferMode = "all" | "none" | "specific"
export type QueueOption = { id: string; name: string }
export type QueueSettings = {
  name: string
  useDefaults: boolean
  slots: number | null
  averageSessionMinutes: number | null
  sessionTimeoutMinutes: number | null
  userTimeoutSeconds: number | null
  agentTimeoutSeconds: number | null
  skillLevel: number | null
  tagId: string | null
  transferMode: QueueTransferMode
  destinationIds: string[]
}
export type AttentionQueue = QueueSettings & { id: string; queueId: string }
export type QueueMutationResult = { ok: true } | { ok: false; message?: string }
export type AttentionQueuesProps = {
  queues: AttentionQueue[]
  tags: QueueOption[]
  generalWaitingCount?: number
  /** Each callback must resolve only after the server has accepted or rejected the mutation. */
  onCreate: (data: {
    queueId: string
    settings: QueueSettings
  }) => Promise<QueueMutationResult>
  onUpdate: (
    id: string,
    settings: QueueSettings,
  ) => Promise<QueueMutationResult>
  onDelete: (id: string) => Promise<QueueMutationResult>
  pageSize?: number
}

type NumericKey =
  | "slots"
  | "averageSessionMinutes"
  | "sessionTimeoutMinutes"
  | "userTimeoutSeconds"
  | "agentTimeoutSeconds"
  | "skillLevel"
type Draft = Omit<QueueSettings, NumericKey | "transferMode"> &
  Record<NumericKey, string> & {
    queueId: string
    transferMode: QueueTransferMode | null
  }

const toDraft = (queue?: AttentionQueue): Draft => ({
  queueId: queue?.queueId ?? "",
  name: queue?.name ?? "",
  useDefaults: queue?.useDefaults ?? true,
  slots: queue?.slots?.toString() ?? "",
  averageSessionMinutes: queue?.averageSessionMinutes?.toString() ?? "",
  sessionTimeoutMinutes: queue?.sessionTimeoutMinutes?.toString() ?? "",
  userTimeoutSeconds: queue?.userTimeoutSeconds?.toString() ?? "",
  agentTimeoutSeconds: queue?.agentTimeoutSeconds?.toString() ?? "",
  skillLevel: queue?.skillLevel?.toString() ?? "",
  tagId: queue?.tagId ?? null,
  transferMode: queue?.transferMode ?? null,
  destinationIds: queue?.destinationIds ?? [],
})

export function AttentionQueues({
  queues,
  tags,
  generalWaitingCount,
  onCreate,
  onUpdate,
  onDelete,
  pageSize = 10,
}: AttentionQueuesProps) {
  const t = useTranslations("attentionQueues")
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(0)
  const [editing, setEditing] = useState<AttentionQueue | "create" | null>(null)
  const [deleting, setDeleting] = useState<AttentionQueue | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const filtered = queues.filter((queue) =>
    `${queue.queueId} ${queue.name}`
      .toLocaleLowerCase()
      .includes(search.toLocaleLowerCase().trim()),
  )
  const size = Number.isInteger(pageSize) && pageSize > 0 ? pageSize : 10
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(filtered.length / size) - 1),
  )
  const displayed = filtered.slice(currentPage * size, (currentPage + 1) * size)
  const transferLabel = (queue: AttentionQueue) => {
    if (queue.transferMode === "all") {
      return t("all")
    }
    if (queue.transferMode === "none") {
      return t("none")
    }
    const names = queue.destinationIds
      .map((id) => queues.find((item) => item.id === id)?.name ?? id)
      .join(", ")
    return `${t("specific")}: ${names || t("none")}`
  }
  const deleteQueue = async () => {
    if (!deleting || pending) {
      return
    }
    setPending(true)
    setError("")
    try {
      const result = await onDelete(deleting.id)
      if (result.ok) {
        setDeleting(null)
      } else {
        setError(result.message || t("operationError"))
      }
    } catch {
      setError(t("operationError"))
    } finally {
      setPending(false)
    }
  }
  return (
    <Card className="gap-4 rounded-xl border-slate-200 py-0 shadow-xs">
      <CardHeader className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
        <div>
          <CardTitle>
            <h2>{t("title")}</h2>
          </CardTitle>
          <p className="mt-1 text-muted-foreground text-sm">
            {t("description")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled type="button" variant="outline">
            {t("import")}
          </Button>
          <Button onClick={() => setEditing("create")} type="button">
            <PlusIcon aria-hidden className="size-4" />
            {t("new")}
          </Button>
        </div>
        <p className="w-full text-muted-foreground text-xs">
          {t("importUnavailable")}
        </p>
      </CardHeader>
      <CardContent className="space-y-3 px-5 pb-5">
        <p className="text-muted-foreground text-xs">
          {t("generalQueue", { count: generalWaitingCount ?? 0 })}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <search className="w-full sm:max-w-64">
            <Input
              aria-label={t("search")}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(0)
              }}
              placeholder={t("search")}
              type="search"
              value={search}
            />
          </search>
          <span className="text-muted-foreground text-xs">
            {t("count", { count: filtered.length })}
          </span>
        </div>
        <section
          aria-label={t("title")}
          className="overflow-x-auto rounded-lg border border-slate-200 [&_[data-slot=table-container]]:overflow-visible"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard access to the scrollable table.
          tabIndex={0}
        >
          <Table className="min-w-[1120px] text-xs">
            <caption className="sr-only">{t("title")}</caption>
            <TableHeader className="bg-slate-50/80 [&_tr]:border-slate-200">
              <TableRow>
                <TableHead
                  className="px-3 py-2.5 text-[11px] text-slate-500"
                  scope="col"
                >
                  {t("id")}
                </TableHead>
                <TableHead
                  className="px-3 py-2.5 text-[11px] text-slate-500"
                  scope="col"
                >
                  {t("name")}
                </TableHead>
                <TableHead
                  className="px-3 py-2.5 text-[11px] text-slate-500"
                  scope="col"
                >
                  {t("transfers")}
                </TableHead>
                <TableHead
                  className="px-3 py-2.5 text-[11px] text-slate-500"
                  scope="col"
                >
                  {t("tag")}
                </TableHead>
                <TableHead
                  className="px-3 py-2.5 text-center text-[11px] text-slate-500"
                  scope="col"
                >
                  {t("skill")}
                </TableHead>
                <TableHead
                  className="px-3 py-2.5 text-center text-[11px] text-slate-500"
                  scope="col"
                >
                  {t("userTimeout")}
                </TableHead>
                <TableHead
                  className="px-3 py-2.5 text-center text-[11px] text-slate-500"
                  scope="col"
                >
                  {t("agentTimeout")}
                </TableHead>
                <TableHead
                  className="px-3 py-2.5 text-center text-[11px] text-slate-500"
                  scope="col"
                >
                  {t("slots")}
                </TableHead>
                <TableHead
                  className="px-3 py-2.5 text-center text-[11px] text-slate-500"
                  scope="col"
                >
                  {t("session")}
                </TableHead>
                <TableHead
                  className="px-3 py-2.5 text-center text-[11px] text-slate-500"
                  scope="col"
                >
                  {t("sessionTimeout")}
                </TableHead>
                <TableHead
                  className="px-3 py-2.5 text-end text-[11px] text-slate-500"
                  scope="col"
                >
                  {t("actions")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {displayed.map((queue) => (
                <TableRow key={queue.id}>
                  <TableCell className="px-3 py-2.5 font-semibold text-slate-800">
                    {queue.queueId}
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-slate-700">
                    {queue.name}
                  </TableCell>
                  <TableCell className="px-3 py-2.5">
                    <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700">
                      {transferLabel(queue)}
                    </span>
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-slate-500">
                    {queue.tagId
                      ? (tags.find((tag) => tag.id === queue.tagId)?.name ??
                        queue.tagId)
                      : t("noTag")}
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-center text-slate-700 tabular-nums">
                    {queue.skillLevel ?? t("defaultValue")}
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-center text-slate-700 tabular-nums">
                    {queue.userTimeoutSeconds ?? t("defaultValue")}
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-center text-slate-700 tabular-nums">
                    {queue.agentTimeoutSeconds ?? t("defaultValue")}
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-center text-slate-700 tabular-nums">
                    {queue.slots ?? t("defaultValue")}
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-center text-slate-700 tabular-nums">
                    {queue.averageSessionMinutes ?? t("defaultValue")}
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-center text-slate-700 tabular-nums">
                    {queue.sessionTimeoutMinutes ?? t("defaultValue")}
                  </TableCell>
                  <TableCell className="px-3 py-2.5">
                    <div className="flex justify-end gap-1">
                      <Button
                        aria-label={t("editNamed", { name: queue.name })}
                        className="size-8 text-slate-500 hover:text-slate-900"
                        onClick={() => setEditing(queue)}
                        size="icon"
                        type="button"
                        variant="ghost"
                      >
                        <PencilIcon aria-hidden className="size-3.5" />
                        <span className="sr-only">{t("edit")}</span>
                      </Button>
                      <Button
                        aria-label={t("deleteNamed", { name: queue.name })}
                        className="size-8 text-rose-500 hover:text-rose-700"
                        onClick={() => {
                          setError("")
                          setDeleting(queue)
                        }}
                        size="icon"
                        type="button"
                        variant="ghost"
                      >
                        <Trash2Icon aria-hidden className="size-3.5" />
                        <span className="sr-only">{t("delete")}</span>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {displayed.length === 0 && (
                <TableRow>
                  <TableCell
                    className="px-3 py-8 text-center text-muted-foreground"
                    colSpan={11}
                  >
                    {t("empty")}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </section>
        <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
          <span>
            {t("displayed", {
              displayed: displayed.length,
              total: queues.length,
            })}
          </span>
          <div className="flex gap-2">
            <Button
              disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}
              size="sm"
              type="button"
              variant="outline"
            >
              {t("previous")}
            </Button>
            <Button
              disabled={(currentPage + 1) * size >= filtered.length}
              onClick={() => setPage(currentPage + 1)}
              size="sm"
              type="button"
              variant="outline"
            >
              {t("next")}
            </Button>
          </div>
        </div>
      </CardContent>
      {editing && (
        <QueueDialog
          key={editing === "create" ? "create" : editing.id}
          onClose={() => setEditing(null)}
          onCreate={onCreate}
          onUpdate={onUpdate}
          queue={editing === "create" ? undefined : editing}
          queues={queues}
          tags={tags}
        />
      )}
      <Dialog
        onOpenChange={(open) => {
          if (!(open || pending)) {
            setDeleting(null)
          }
        }}
        open={!!deleting}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{t("deleteTitle")}</DialogTitle>
            <DialogDescription>
              {t("deleteDescription", { name: deleting?.name ?? "" })}
            </DialogDescription>
          </DialogHeader>
          {error && (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              disabled={pending}
              onClick={() => setDeleting(null)}
              type="button"
              variant="outline"
            >
              {t("cancel")}
            </Button>
            <Button
              disabled={pending}
              onClick={deleteQueue}
              type="button"
              variant="destructive"
            >
              {t("delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

function QueueDialog({
  queue,
  queues,
  tags,
  onClose,
  onCreate,
  onUpdate,
}: {
  queue?: AttentionQueue
  queues: AttentionQueue[]
  tags: QueueOption[]
  onClose: () => void
  onCreate: AttentionQueuesProps["onCreate"]
  onUpdate: AttentionQueuesProps["onUpdate"]
}) {
  const t = useTranslations("attentionQueues")
  const prefix = useId()
  const [draft, setDraft] = useState(() => toDraft(queue))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const fields: { key: NumericKey; label: string; help: string }[] = [
    { key: "slots", label: t("slots"), help: t("slotsHelp") },
    {
      key: "averageSessionMinutes",
      label: t("session"),
      help: t("sessionHelp"),
    },
    {
      key: "sessionTimeoutMinutes",
      label: t("sessionTimeout"),
      help: t("sessionTimeoutHelp"),
    },
    {
      key: "userTimeoutSeconds",
      label: t("userTimeout"),
      help: t("userTimeoutHelp"),
    },
    {
      key: "agentTimeoutSeconds",
      label: t("agentTimeout"),
      help: t("agentTimeoutHelp"),
    },
    { key: "skillLevel", label: t("skill"), help: t("skillHelp") },
  ]
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending) {
      return
    }
    const sessionLimit = draft.sessionTimeoutMinutes
    const invalidSessionLimit =
      sessionLimit !== "" &&
      (!Number.isInteger(Number(sessionLimit)) ||
        Number(sessionLimit) < 0 ||
        Number(sessionLimit) > 2_147_483_647)
    const numbers = fields
      .filter(({ key }) => key !== "sessionTimeoutMinutes")
      .map(({ key }) => draft[key])
    if (
      !(draft.queueId.trim() && draft.name.trim() && draft.transferMode) ||
      invalidSessionLimit ||
      (!draft.useDefaults &&
        numbers.some(
          (value) =>
            value === "" ||
            !Number.isInteger(Number(value)) ||
            Number(value) < 0 ||
            Number(value) > 2_147_483_647,
        ))
    ) {
      setError(t("invalid"))
      return
    }
    const settings: QueueSettings = {
      name: draft.name.trim(),
      useDefaults: draft.useDefaults,
      slots: draft.useDefaults ? null : Number(draft.slots),
      averageSessionMinutes: draft.useDefaults
        ? null
        : Number(draft.averageSessionMinutes),
      sessionTimeoutMinutes:
        draft.useDefaults || draft.sessionTimeoutMinutes === ""
          ? null
          : Number(draft.sessionTimeoutMinutes),
      userTimeoutSeconds: draft.useDefaults
        ? null
        : Number(draft.userTimeoutSeconds),
      agentTimeoutSeconds: draft.useDefaults
        ? null
        : Number(draft.agentTimeoutSeconds),
      skillLevel: draft.useDefaults ? null : Number(draft.skillLevel),
      tagId: draft.tagId,
      transferMode: draft.transferMode,
      destinationIds:
        draft.transferMode === "specific" ? draft.destinationIds : [],
    }
    setPending(true)
    setError("")
    try {
      const result = queue
        ? await onUpdate(queue.id, settings)
        : await onCreate({ queueId: draft.queueId.trim(), settings })
      if (result.ok) {
        onClose()
      } else {
        setError(result.message || t("operationError"))
      }
    } catch {
      setError(t("operationError"))
    } finally {
      setPending(false)
    }
  }
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!(open || pending)) {
          onClose()
        }
      }}
      open
    >
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
        showCloseButton={false}
      >
        <DialogHeader>
          <DialogTitle>{queue ? t("editTitle") : t("createTitle")}</DialogTitle>
          <DialogDescription>{t("dialogDescription")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor={`${prefix}-id`}>{t("id")}</label>
              <Input
                autoCapitalize="none"
                disabled={!!queue || pending}
                id={`${prefix}-id`}
                onChange={(event) =>
                  setDraft({ ...draft, queueId: event.target.value })
                }
                required
                spellCheck={false}
                value={draft.queueId}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${prefix}-name`}>{t("name")}</label>
              <Input
                disabled={pending}
                id={`${prefix}-name`}
                onChange={(event) =>
                  setDraft({ ...draft, name: event.target.value })
                }
                required
                value={draft.name}
              />
            </div>
          </div>
          <label
            className="flex items-center gap-2"
            htmlFor={`${prefix}-defaults`}
          >
            <input
              checked={draft.useDefaults}
              disabled={pending}
              id={`${prefix}-defaults`}
              onChange={(event) =>
                setDraft({ ...draft, useDefaults: event.target.checked })
              }
              type="checkbox"
            />
            {t("useDefaults")}
          </label>
          <p className="text-muted-foreground text-sm">
            {t("runtimeUnavailable")}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.map(({ key, label, help }) => (
              <div className="space-y-1" key={key}>
                <label htmlFor={`${prefix}-${key}`}>{label}</label>
                <p
                  className="text-muted-foreground text-xs"
                  id={`${prefix}-${key}-help`}
                >
                  {help}
                </p>
                <Input
                  aria-describedby={`${prefix}-${key}-help`}
                  disabled={draft.useDefaults || pending}
                  id={`${prefix}-${key}`}
                  max={2_147_483_647}
                  min={0}
                  onChange={(event) =>
                    setDraft({ ...draft, [key]: event.target.value })
                  }
                  required={
                    !draft.useDefaults && key !== "sessionTimeoutMinutes"
                  }
                  step={1}
                  type="number"
                  value={draft[key]}
                />
              </div>
            ))}
          </div>
          <div className="space-y-1">
            <label htmlFor={`${prefix}-tag`}>{t("tag")}</label>
            <p
              className="text-muted-foreground text-xs"
              id={`${prefix}-tag-help`}
            >
              {t("tagHelp")}
            </p>
            <select
              aria-describedby={`${prefix}-tag-help`}
              className="h-9 w-full rounded-md border bg-background px-3 text-sm"
              disabled={pending}
              id={`${prefix}-tag`}
              onChange={(event) =>
                setDraft({ ...draft, tagId: event.target.value || null })
              }
              value={draft.tagId ?? ""}
            >
              <option value="">{t("noTag")}</option>
              {tags.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.name}
                </option>
              ))}
            </select>
          </div>
          <fieldset className="space-y-2">
            <legend className="font-medium">{t("transfers")}</legend>
            {(
              [
                { mode: "all", label: t("all") },
                { mode: "none", label: t("none") },
                { mode: "specific", label: t("specific") },
              ] as const
            ).map(({ mode, label }) => (
              <label
                className="flex items-center gap-2"
                htmlFor={`${prefix}-mode-${mode}`}
                key={mode}
              >
                <input
                  checked={draft.transferMode === mode}
                  disabled={pending}
                  id={`${prefix}-mode-${mode}`}
                  name={`${prefix}-mode`}
                  onChange={() => setDraft({ ...draft, transferMode: mode })}
                  required
                  type="radio"
                  value={mode}
                />
                {label}
              </label>
            ))}
          </fieldset>
          {draft.transferMode === "specific" && (
            <fieldset className="space-y-2">
              <legend className="font-medium">{t("allowedQueues")}</legend>
              <p
                className="text-muted-foreground text-xs"
                id={`${prefix}-allowed-help`}
              >
                {t("allowedHelp")}
              </p>
              {queues
                .filter((item) => item.id !== queue?.id)
                .map((item) => (
                  <label
                    className="flex items-center gap-2"
                    htmlFor={`${prefix}-destination-${item.id}`}
                    key={item.id}
                  >
                    <input
                      aria-describedby={`${prefix}-allowed-help`}
                      checked={draft.destinationIds.includes(item.id)}
                      disabled={pending}
                      id={`${prefix}-destination-${item.id}`}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          destinationIds: event.target.checked
                            ? [...draft.destinationIds, item.id]
                            : draft.destinationIds.filter(
                                (id) => id !== item.id,
                              ),
                        })
                      }
                      type="checkbox"
                    />
                    {item.name}
                  </label>
                ))}
            </fieldset>
          )}
          {error && (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              disabled={pending}
              onClick={onClose}
              type="button"
              variant="outline"
            >
              {t("cancel")}
            </Button>
            <Button disabled={pending} type="submit">
              {queue ? t("save") : t("create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
