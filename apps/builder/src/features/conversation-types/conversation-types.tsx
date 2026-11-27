"use client"

import type {
  ConversationTypeSegment,
  ConversationTypeSettings,
  CreateConversationType,
} from "@chatbotx.io/database/partials"
import { Badge } from "@chatbotx.io/ui/components/ui/badge"
import { Button } from "@chatbotx.io/ui/components/ui/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@chatbotx.io/ui/components/ui/card"
import { Checkbox } from "@chatbotx.io/ui/components/ui/checkbox"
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
import { useId, useState, useTransition } from "react"
import { ConversationTypeDialog } from "./type-dialog"

const segmentLabelKeyByValue = {
  none: "none",
  residentialCustomers: "segments.residentialCustomers",
  businesses: "segments.businesses",
} as const satisfies Record<ConversationTypeSegment, string>

export type ConversationTypeRow = ConversationTypeSettings & {
  id: string
  typeId: string
}
export type ConversationTypeQueueOption = {
  id: string
  queueId: string
  name: string
}
export type TypeMutationResult = { ok: true } | { ok: false; message?: string }
export type ConversationTypesProps = {
  types: ConversationTypeRow[]
  queues: ConversationTypeQueueOption[]
  onCreate: (data: CreateConversationType) => Promise<TypeMutationResult>
  onUpdate: (
    id: string,
    settings: ConversationTypeSettings,
  ) => Promise<TypeMutationResult>
  onDelete: (id: string) => Promise<TypeMutationResult>
  onDeleteMany: (ids: string[]) => Promise<TypeMutationResult>
  pageSize?: number
}

export function ConversationTypes({
  types,
  queues,
  onCreate,
  onUpdate,
  onDelete,
  onDeleteMany,
  pageSize = 10,
}: ConversationTypesProps) {
  const t = useTranslations("conversationTypes")
  const common = useTranslations()
  const importHelpId = useId()
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<string[]>([])
  const [editing, setEditing] = useState<ConversationTypeRow | "create" | null>(
    null,
  )
  const [deleting, setDeleting] = useState<string[]>([])
  const [error, setError] = useState("")
  const [pending, startTransition] = useTransition()
  const query = search.trim().toLocaleLowerCase()
  const filtered = types.filter((type) =>
    `${type.typeId} ${type.name}`.toLocaleLowerCase().includes(query),
  )
  const size = Number.isInteger(pageSize) && pageSize > 0 ? pageSize : 10
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(filtered.length / size) - 1),
  )
  const displayed = filtered.slice(currentPage * size, (currentPage + 1) * size)
  const selection = selected.filter((id) =>
    types.some((type) => type.id === id),
  )
  const allDisplayedSelected =
    displayed.length > 0 &&
    displayed.every((type) => selection.includes(type.id))
  const requestDelete = (ids: string[]) => {
    setError("")
    setDeleting(ids)
  }
  const confirmDelete = () => {
    if (pending || deleting.length === 0) {
      return
    }
    startTransition(async () => {
      setError("")
      try {
        const result =
          deleting.length === 1
            ? await onDelete(deleting[0])
            : await onDeleteMany(deleting)
        if (result.ok) {
          setSelected((ids) => ids.filter((id) => !deleting.includes(id)))
          setDeleting([])
        } else {
          setError(result.message || t("operationError"))
        }
      } catch {
        setError(t("operationError"))
      }
    })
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
          <Button
            disabled={selection.length === 0}
            onClick={() => requestDelete(selection)}
            type="button"
            variant="outline"
          >
            {t("deleteTypes")}
          </Button>
          <Button
            aria-describedby={importHelpId}
            disabled
            type="button"
            variant="outline"
          >
            {t("import")}
          </Button>
          <Button onClick={() => setEditing("create")} type="button">
            <PlusIcon aria-hidden className="size-4" />
            {t("new")}
          </Button>
        </div>
        <p className="w-full text-muted-foreground text-xs" id={importHelpId}>
          {t("importUnavailable")}
        </p>
      </CardHeader>
      <CardContent className="space-y-3 px-5 pb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <search>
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
        <p className="text-muted-foreground text-xs">
          {t("selectionHelp", { count: selection.length })}
        </p>
        <section
          aria-label={t("title")}
          className="overflow-x-auto rounded-lg border border-slate-200 [&_[data-slot=table-container]]:overflow-visible"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard access to the scrollable table.
          tabIndex={0}
        >
          <Table className="min-w-[720px] text-xs">
            <caption className="sr-only">{t("title")}</caption>
            <TableHeader className="bg-slate-50/80 [&_tr]:border-slate-200">
              <TableRow>
                <TableHead
                  className="px-3 py-2.5 text-[11px] text-slate-500"
                  scope="col"
                >
                  <div className="flex items-center gap-3">
                    <Checkbox
                      aria-label={t("selectPage")}
                      checked={allDisplayedSelected}
                      disabled={displayed.length === 0}
                      indeterminate={
                        !allDisplayedSelected &&
                        displayed.some((type) => selection.includes(type.id))
                      }
                      onCheckedChange={(checked) =>
                        setSelected((ids) =>
                          checked
                            ? [
                                ...new Set([
                                  ...ids,
                                  ...displayed.map((type) => type.id),
                                ]),
                              ]
                            : ids.filter(
                                (id) =>
                                  !displayed.some((type) => type.id === id),
                              ),
                        )
                      }
                    />
                    {t("id")}
                  </div>
                </TableHead>
                <TableHead
                  className="px-3 py-2.5 text-[11px] text-slate-500"
                  scope="col"
                >
                  {common("fields.name.label")}
                </TableHead>
                <TableHead
                  className="px-3 py-2.5 text-[11px] text-slate-500"
                  scope="col"
                >
                  {t("queues")}
                </TableHead>
                <TableHead
                  className="px-3 py-2.5 text-[11px] text-slate-500"
                  scope="col"
                >
                  {t("segment")}
                </TableHead>
                <TableHead
                  className="px-3 py-2.5 text-end text-[11px] text-slate-500"
                  scope="col"
                >
                  {common("actions.actions")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {displayed.map((type) => (
                <TableRow key={type.id}>
                  <TableCell className="px-3 py-2.5">
                    <div className="flex items-center gap-3">
                      <Checkbox
                        aria-label={t("selectNamed", { name: type.name })}
                        checked={selection.includes(type.id)}
                        onCheckedChange={(checked) =>
                          setSelected((ids) =>
                            checked
                              ? [...new Set([...ids, type.id])]
                              : ids.filter((id) => id !== type.id),
                          )
                        }
                      />
                      <span className="font-semibold text-slate-800">
                        {type.typeId}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-slate-700">
                    {type.name}
                  </TableCell>
                  <TableCell className="whitespace-normal px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {type.queueMode === "all" && (
                        <Badge variant="secondary">{t("all")}</Badge>
                      )}
                      {type.queueMode === "specific" &&
                        (type.queueIds.length === 0 ? (
                          <Badge variant="outline">{t("noQueues")}</Badge>
                        ) : (
                          type.queueIds.map((id) => (
                            <Badge key={id} variant="outline">
                              {queues.find((queue) => queue.id === id)?.name ??
                                t("missingQueue", { id })}
                            </Badge>
                          ))
                        ))}
                    </div>
                  </TableCell>
                  <TableCell className="px-3 py-2.5">
                    {t(segmentLabelKeyByValue[type.segment ?? "none"])}
                  </TableCell>
                  <TableCell className="px-3 py-2.5">
                    <div className="flex justify-end gap-1">
                      <Button
                        aria-label={t("editNamed", { name: type.name })}
                        className="size-8 text-slate-500 hover:text-slate-900"
                        onClick={() => setEditing(type)}
                        size="icon"
                        type="button"
                        variant="ghost"
                      >
                        <PencilIcon aria-hidden className="size-3.5" />
                        <span className="sr-only">
                          {common("actions.edit")}
                        </span>
                      </Button>
                      <Button
                        aria-label={t("deleteNamed", { name: type.name })}
                        className="size-8 text-rose-500 hover:text-rose-700"
                        onClick={() => requestDelete([type.id])}
                        size="icon"
                        type="button"
                        variant="ghost"
                      >
                        <Trash2Icon aria-hidden className="size-3.5" />
                        <span className="sr-only">
                          {common("actions.delete")}
                        </span>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {displayed.length === 0 && (
                <TableRow>
                  <TableCell
                    className="px-3 py-8 text-center text-muted-foreground"
                    colSpan={5}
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
              total: types.length,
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
        <ConversationTypeDialog
          key={editing === "create" ? "create" : editing.id}
          onClose={() => setEditing(null)}
          onCreate={onCreate}
          onUpdate={onUpdate}
          queues={queues}
          type={editing === "create" ? undefined : editing}
        />
      )}
      <Dialog
        onOpenChange={(open) => {
          if (!(open || pending)) {
            setDeleting([])
          }
        }}
        open={deleting.length > 0}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{t("deleteTitle")}</DialogTitle>
            <DialogDescription>
              {t("deleteDescription", { count: deleting.length })}
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-40 list-disc overflow-y-auto ps-5 text-sm">
            {deleting.map((id) => (
              <li key={id}>
                {types.find((type) => type.id === id)?.name ?? id}
              </li>
            ))}
          </ul>
          {error && <p role="alert">{error}</p>}
          <DialogFooter>
            <Button
              autoFocus
              disabled={pending}
              onClick={() => setDeleting([])}
              type="button"
              variant="outline"
            >
              {common("actions.cancel")}
            </Button>
            <Button
              disabled={pending}
              onClick={confirmDelete}
              type="button"
              variant="destructive"
            >
              {common("actions.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
