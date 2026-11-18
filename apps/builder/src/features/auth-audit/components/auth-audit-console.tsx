"use client"

import {
  type authAuditChannelValues,
  authAuditCountryValues,
  authAuditEventValues,
  authAuditMethodValues,
  authAuditResultValues,
} from "@chatbotx.io/database/partials"
import { Button } from "@chatbotx.io/ui/components/ui/button"
import { Input } from "@chatbotx.io/ui/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chatbotx.io/ui/components/ui/select"
import { useLocale, useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { type FormEvent, useState } from "react"
import { toast } from "sonner"
import { exportAuthAuditAction } from "../actions/export-auth-audit.action"
import { listAuthAuditLogs } from "../queries/list-auth-audit-logs"
import type { AuthAuditFilterValues } from "../schema"

type Result = Awaited<ReturnType<typeof listAuthAuditLogs>>
type Cursor = NonNullable<Result["nextCursor"]>

const emptyDraft = {
  user: "",
  from: "",
  to: "",
  country: "",
  event: "",
  result: "",
  reason: "",
  method: "",
  ipAddress: "",
}

type Draft = typeof emptyDraft

const browserPatterns = [
  ["Edge", /Edg\//],
  ["Firefox", /Firefox\//],
  ["Chrome", /Chrome\//],
  ["Safari", /Safari\//],
] as const
const devicePatterns = [
  ["Android", /Android/],
  ["iOS", /iPhone|iPad/],
  ["Windows", /Windows/],
  ["macOS", /Mac OS/],
] as const

function browserDevice(userAgent: string | null): string {
  if (!userAgent) {
    return "—"
  }
  const browser = browserPatterns.find(([, pattern]) =>
    pattern.test(userAgent),
  )?.[0]
  const device = devicePatterns.find(([, pattern]) =>
    pattern.test(userAgent),
  )?.[0]
  return browser && device ? `${browser} · ${device}` : userAgent
}

function toFilters(draft: Draft): AuthAuditFilterValues {
  const filtered: Record<string, string> = {}
  for (const [key, value] of Object.entries(draft)) {
    if (value.trim()) {
      filtered[key] =
        key === "from" || key === "to"
          ? new Date(value).toISOString()
          : value.trim()
    }
  }
  return filtered as AuthAuditFilterValues
}

export function AuthAuditConsole({
  initial,
  canExport,
}: {
  initial: Result
  canExport: boolean
}) {
  const t = useTranslations("auditoria")
  const locale = useLocale()
  const filterLabels = {
    user: t("filters.user"),
    from: t("filters.from"),
    to: t("filters.to"),
    country: t("filters.country"),
    event: t("filters.event"),
    result: t("filters.result"),
    reason: t("filters.reason"),
    method: t("filters.method"),
    ipAddress: t("filters.ipAddress"),
  } satisfies Record<keyof Draft, string>
  const columnLabels = {
    date: t("columns.date"),
    country: t("columns.country"),
    user: t("columns.user"),
    method: t("columns.method"),
    target: t("columns.target"),
    event: t("columns.event"),
    result: t("columns.result"),
    reason: t("columns.reason"),
    ipAddress: t("columns.ipAddress"),
    device: t("columns.device"),
  }
  /**
   * El servicio guarda códigos estables en inglés (#15419). Se traducen para
   * leer el registro; un código nuevo o histórico cae al valor crudo.
   */
  const reasonLabels: Partial<Record<string, string>> = {
    invalid_credentials: t("reasons.invalid_credentials"),
    email_not_verified: t("reasons.email_not_verified"),
    invalid_or_expired_link: t("reasons.invalid_or_expired_link"),
    account_restricted: t("reasons.account_restricted"),
    authentication_rejected: t("reasons.authentication_rejected"),
  }
  const labels = {
    countries: {
      co: t("countries.co"),
      ar: t("countries.ar"),
      unknown: t("countries.unknown"),
    } satisfies Record<(typeof authAuditCountryValues)[number], string>,
    results: {
      success: t("results.success"),
      rejected: t("results.rejected"),
    } satisfies Record<(typeof authAuditResultValues)[number], string>,
    methods: {
      google: t("methods.google"),
      email: t("methods.email"),
      access_link: t("methods.access_link"),
    } satisfies Record<(typeof authAuditMethodValues)[number], string>,
    channels: {
      email: t("channels.email"),
      phone: t("channels.phone"),
      whatsapp: t("channels.whatsapp"),
    } satisfies Record<(typeof authAuditChannelValues)[number], string>,
    reasons: reasonLabels,
    events: {
      sign_in_success: t("events.sign_in_success"),
      sign_in_rejected: t("events.sign_in_rejected"),
      email_magic_link_requested: t("events.email_magic_link_requested"),
      email_magic_link_used: t("events.email_magic_link_used"),
      sign_out: t("events.sign_out"),
      sign_out_inactivity: t("events.sign_out_inactivity"),
      access_link_requested: t("events.access_link_requested"),
      access_link_used: t("events.access_link_used"),
      access_link_expired: t("events.access_link_expired"),
      password_reset_requested: t("events.password_reset_requested"),
      password_reset_completed: t("events.password_reset_completed"),
      password_reset_failed: t("events.password_reset_failed"),
      account_locked: t("events.account_locked"),
      account_unlocked: t("events.account_unlocked"),
      user_deactivated: t("events.user_deactivated"),
      recaptcha_disabled: t("events.recaptcha_disabled"),
      recaptcha_enabled: t("events.recaptcha_enabled"),
    } satisfies Record<(typeof authAuditEventValues)[number], string>,
  }
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [applied, setApplied] = useState<AuthAuditFilterValues>({})
  const [result, setResult] = useState(initial)
  const [history, setHistory] = useState<(Cursor | undefined)[]>([])
  const [pending, setPending] = useState(false)
  const { executeAsync: requestExport, isPending: exportPending } = useAction(
    exportAuthAuditAction,
  )

  async function load(
    filters: AuthAuditFilterValues,
    cursor?: Cursor,
    asOf?: string,
  ) {
    setPending(true)
    try {
      return await listAuthAuditLogs({ filters, cursor, asOf })
    } catch {
      toast.error(t("loadError"))
      return null
    } finally {
      setPending(false)
    }
  }

  async function consult(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (draft.from && draft.to && draft.from > draft.to) {
      toast.error(t("invalidRange"))
      return
    }
    const filters = toFilters(draft)
    const next = await load(filters)
    if (next) {
      setApplied(filters)
      setResult(next)
      setHistory([])
    }
  }

  async function changePage(
    cursor: Cursor | undefined,
    previous: (Cursor | undefined)[],
  ) {
    const next = await load(applied, cursor, result.asOf)
    if (next) {
      setResult(next)
      setHistory(previous)
    }
  }

  async function exportRows() {
    const response = await requestExport({
      filters: applied,
      asOf: result.asOf,
    })
    if (response?.data) {
      toast.success(t("exportQueued"))
    } else {
      toast.error(t("exportError"))
    }
  }

  const textInput = (key: "user" | "reason" | "ipAddress") => (
    <label
      className="flex flex-col gap-1.5 font-medium text-muted-foreground text-xs"
      htmlFor={`auth-audit-${key}`}
    >
      {filterLabels[key]}
      <Input
        className="h-9"
        id={`auth-audit-${key}`}
        maxLength={200}
        onChange={(event) =>
          setDraft((current) => ({ ...current, [key]: event.target.value }))
        }
        value={draft[key]}
      />
    </label>
  )

  const selectLabel = (
    key: "country" | "event" | "result" | "method",
    value: string,
  ): string => {
    if (key === "country") {
      return labels.countries[value as (typeof authAuditCountryValues)[number]]
    }
    if (key === "result") {
      return labels.results[value as (typeof authAuditResultValues)[number]]
    }
    if (key === "method") {
      return labels.methods[value as (typeof authAuditMethodValues)[number]]
    }
    return labels.events[value as (typeof authAuditEventValues)[number]]
  }

  const selectInput = (
    key: "country" | "event" | "result" | "method",
    values: readonly string[],
  ) => (
    <div className="flex flex-col gap-1.5 font-medium text-muted-foreground text-xs">
      <span id={`auth-audit-${key}-label`}>{filterLabels[key]}</span>
      <Select
        items={[
          { label: t("filters.all"), value: "all" },
          ...values.map((value) => ({ label: selectLabel(key, value), value })),
        ]}
        onValueChange={(value) =>
          setDraft((current) => ({
            ...current,
            [key]: value === "all" ? "" : String(value),
          }))
        }
        value={draft[key] || "all"}
      >
        <SelectTrigger
          aria-labelledby={`auth-audit-${key}-label`}
          className="h-9 w-full"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t("filters.all")}</SelectItem>
          {values.map((value) => (
            <SelectItem key={value} value={value}>
              {selectLabel(key, value)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )

  function dateLabel(row: Result["items"][number]) {
    const timeZone = {
      co: "America/Bogota",
      ar: "America/Argentina/Buenos_Aires",
      unknown: "UTC",
    }[row.country]
    const formatted = new Intl.DateTimeFormat(locale, {
      dateStyle: "short",
      timeStyle: "medium",
      timeZone,
    }).format(new Date(row.createdAt))
    return `${formatted} (${timeZone})`
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-bold text-xl tracking-tight">{t("title")}</h1>
        {canExport && (
          <Button
            disabled={pending || exportPending}
            onClick={exportRows}
            type="button"
            variant="outline"
          >
            {t("exportCsv")}
          </Button>
        )}
      </div>
      <form
        className="rounded-xl border bg-card p-5 shadow-sm"
        onSubmit={consult}
      >
        <div className="grid grid-cols-2 gap-x-4 gap-y-4 md:grid-cols-3 xl:grid-cols-4">
          {textInput("user")}
          {(["from", "to"] as const).map((key) => (
            <label
              className="flex flex-col gap-1.5 font-medium text-muted-foreground text-xs"
              htmlFor={`auth-audit-${key}`}
              key={key}
            >
              {filterLabels[key]}
              <Input
                className="h-9"
                id={`auth-audit-${key}`}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    [key]: event.target.value,
                  }))
                }
                type="datetime-local"
                value={draft[key]}
              />
            </label>
          ))}
          {selectInput("country", authAuditCountryValues)}
          {selectInput("event", authAuditEventValues)}
          {selectInput("result", authAuditResultValues)}
          {textInput("reason")}
          {selectInput("method", authAuditMethodValues)}
          {textInput("ipAddress")}
        </div>
        <div className="mt-5 flex justify-end">
          <Button disabled={pending} type="submit">
            {t("consult")}
          </Button>
        </div>
      </form>
      <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
        <table className="w-full min-w-[1200px] text-start text-xs">
          <thead className="border-b bg-muted/50">
            <tr>
              {(
                [
                  "date",
                  "country",
                  "user",
                  "method",
                  "target",
                  "event",
                  "result",
                  "reason",
                  "ipAddress",
                  "device",
                ] as const
              ).map((key) => (
                <th
                  className="px-4 py-3 text-start font-semibold"
                  key={key}
                  scope="col"
                >
                  {columnLabels[key]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.items.map((row) => (
              <tr
                className="border-b align-top transition-colors last:border-b-0 hover:bg-muted/30"
                key={row.id}
              >
                <td className="whitespace-nowrap px-4 py-3">
                  {dateLabel(row)}
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  {labels.countries[row.country]}
                </td>
                <td className="px-4 py-3">
                  {row.userName ||
                    row.userEmail ||
                    row.attemptedIdentifier ||
                    "—"}
                  {row.userName && row.userEmail ? ` · ${row.userEmail}` : ""}
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  {row.method && labels.methods[row.method]}
                  {!row.method && row.channel && labels.channels[row.channel]}
                  {!(row.method || row.channel) && "—"}
                </td>
                <td className="px-4 py-3">
                  {row.targetUserName || row.targetUserEmail || "—"}
                  {row.targetUserName && row.targetUserEmail
                    ? ` · ${row.targetUserEmail}`
                    : ""}
                </td>
                <td className="px-4 py-3">{labels.events[row.event]}</td>
                <td className="whitespace-nowrap px-4 py-3">
                  <span
                    className={
                      row.result === "success"
                        ? "inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700"
                        : "inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 font-semibold text-red-700"
                    }
                  >
                    {labels.results[row.result]}
                  </span>
                </td>
                <td className="px-4 py-3">
                  {row.reason
                    ? (labels.reasons[row.reason] ?? row.reason)
                    : "—"}
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  {row.ipAddress || "—"}
                </td>
                <td
                  className="max-w-52 break-words px-4 py-3"
                  title={row.userAgent ?? undefined}
                >
                  {browserDevice(row.userAgent)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {result.items.length === 0 && (
          <p className="p-10 text-center text-muted-foreground text-sm">
            {t("noResults")}
          </p>
        )}
      </div>
      <div className="flex items-center justify-end gap-3">
        <Button
          disabled={pending || history.length === 0}
          onClick={() => changePage(history.at(-1), history.slice(0, -1))}
          type="button"
          variant="outline"
        >
          {t("previous")}
        </Button>
        <Button
          disabled={pending || !result.nextCursor}
          onClick={() =>
            changePage(result.nextCursor, [
              ...history,
              history.length ? history.at(-1) : undefined,
            ])
          }
          type="button"
          variant="outline"
        >
          {t("next")}
        </Button>
      </div>
    </section>
  )
}
