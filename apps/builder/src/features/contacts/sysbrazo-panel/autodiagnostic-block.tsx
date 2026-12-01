"use client"

import { ActivityIcon, ArrowRightIcon, RefreshCwIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { client } from "@/lib/orpc/orpc"
import type { SysbrazoDiagnosticSummary } from "../schema/sysbrazo-support"
import { AutodiagnosticDialog } from "./autodiagnostic-dialog"
import { AutodiagnosticHistoryDialog } from "./autodiagnostic-history-dialog"
import { DiagnosticStatusPill, sourceLabelKey } from "./diagnostic-labels"
import { formatDiagnosticDate, isStaleCreatedRun } from "./format-support"
import { PanelSection } from "./panel-section"
import { getReasonLabel } from "./sysbrazo-labels"

/**
 * Bloque "Autodiagnóstico" del panel (#15466): últimas 3 ejecuciones (más
 * reciente primero), botón "Realizar" (solo con permiso explícito
 * `runAutodiagnostic`), pie con Actualizar e historial completo. Mismo look
 * que el portal de Sysbrazo (card blanca, motivo en español por fila,
 * flecha a la derecha).
 *
 * La ejecución real corre en Sysbrazo (origen `chatbotx`): este bloque solo
 * dispara el POST autorizado y sigue el progreso real del run en el diálogo.
 */

type ListState =
  | { status: "loading" }
  | { status: "ok"; items: SysbrazoDiagnosticSummary[]; total: number }
  | { status: "error" }
  | { status: "notFound" }

const LIST_SIZE = 3

/** Estados de una ejecución en curso (mismo set que Sysbrazo). */
const ACTIVE_RUN_STATUSES = new Set<SysbrazoDiagnosticSummary["status"]>([
  "created",
  "running",
  "delayed",
  "paused",
])

/** Motivo en español por ejecución; los finalizados muestran "Sin fallas". */
const runTitle = (
  run: SysbrazoDiagnosticSummary,
  t: (key: string) => string,
): string => {
  if (run.status === "finished") {
    return t("autodiagnostic.noIssues")
  }
  const reason = run.reason?.trim()
  if (reason) {
    return getReasonLabel(reason)
  }
  return "—"
}

export const AutodiagnosticBlock = ({
  workspaceId,
  contactId,
  conversationId,
  expectedIdentityVersion,
  hasCpe,
}: {
  workspaceId: string
  contactId: string
  conversationId: string
  expectedIdentityVersion: string
  hasCpe: boolean
}) => {
  const t = useTranslations("sysbrazoPanel")
  const [list, setList] = useState<ListState>({ status: "loading" })
  const [canRun, setCanRun] = useState<boolean | null>(null)
  const [starting, setStarting] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [dialogRunId, setDialogRunId] = useState<number | null>(null)
  const requestSeqRef = useRef(0)
  const contextSeqRef = useRef(0)

  const load = useCallback(async () => {
    const seq = ++requestSeqRef.current
    setList({ status: "loading" })
    try {
      const res =
        await client.contactsAPIs.getSysbrazoAutodiagnosticsAuthenticatedAPI({
          workspaceId,
          contactId,
          conversationId,
          expectedIdentityVersion,
          page: 1,
          perPage: LIST_SIZE,
        })
      if (requestSeqRef.current !== seq) {
        return
      }
      setList(
        res.found
          ? { status: "ok", items: res.items, total: res.total }
          : { status: "notFound" },
      )
    } catch {
      if (requestSeqRef.current === seq) {
        setList({ status: "error" })
      }
    }
  }, [workspaceId, contactId, conversationId, expectedIdentityVersion])

  useEffect(() => {
    load().catch(() => undefined)
    return () => {
      // Al cambiar de contacto se descarta cualquier respuesta en vuelo.
      requestSeqRef.current += 1
      contextSeqRef.current += 1
    }
  }, [load])

  useEffect(() => {
    let active = true
    client.contactsAPIs
      .getSysbrazoAutodiagnosticCapabilityAuthenticatedAPI({ workspaceId })
      .then((res) => {
        if (active) {
          setCanRun(res.canRun)
        }
      })
      .catch(() => {
        if (active) {
          setCanRun(false)
        }
      })
    return () => {
      active = false
    }
  }, [workspaceId])

  // La card NO se refresca sola NUNCA. Carga al entrar/al cambiar de
  // contacto, al tocar "Actualizar" y una vez tras mandar un autodiagnóstico.
  // El progreso en vivo se sigue desde el modal de detalle; la card no
  // martilla la red con polling.
  const activeRuns =
    list.status === "ok"
      ? list.items.filter((run) => ACTIVE_RUN_STATUSES.has(run.status))
      : []
  const allActiveStuckCreated =
    activeRuns.length > 0 && activeRuns.every(isStaleCreatedRun)

  const handleStart = async () => {
    if (starting) {
      return
    }
    setStarting(true)
    const seq = contextSeqRef.current
    try {
      const res =
        await client.contactsAPIs.startSysbrazoAutodiagnosticAuthenticatedAPI({
          workspaceId,
          contactId,
          conversationId,
          expectedIdentityVersion,
        })
      if (contextSeqRef.current !== seq) {
        return
      }
      if (res.status === "ok" || res.status === "running") {
        // Un solo refresco: la lista tiene que mostrar el run recién creado.
        load().catch(() => undefined)
        if (res.run_id != null) {
          setDialogRunId(res.run_id)
        }
      } else {
        toast.error(res.message ?? t("autodiagnostic.startError"))
      }
    } catch (error) {
      if (contextSeqRef.current === seq) {
        toast.error(
          error instanceof Error
            ? error.message
            : t("autodiagnostic.startError"),
        )
      }
    } finally {
      if (contextSeqRef.current === seq) {
        setStarting(false)
      }
    }
  }

  /** Al terminar la ejecución en el diálogo, la lista se refresca sola. */
  const handleTerminal = useCallback(() => {
    load().catch(() => undefined)
  }, [load])

  const runButton = (
    <button
      aria-label={t("autodiagnostic.run")}
      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 font-medium text-[12.5px] text-primary-foreground shadow-2xs transition-colors hover:bg-primary/90 disabled:opacity-60"
      disabled={starting}
      onClick={handleStart}
      type="button"
    >
      <ActivityIcon aria-hidden="true" className="size-3.5" />
      {t("autodiagnostic.runShort")}
    </button>
  )

  return (
    <>
      <PanelSection
        actions={
          list.status !== "notFound" && canRun === true && hasCpe
            ? runButton
            : null
        }
        title={t("autodiagnostic.title")}
      >
        <div>
          {list.status === "loading" ? (
            <p className="flex items-center justify-center gap-1.5 py-3 font-medium text-[12.5px] text-muted-foreground">
              <RefreshCwIcon
                aria-hidden="true"
                className="size-3.5 animate-spin"
              />
              {t("autodiagnostic.loading")}
            </p>
          ) : null}

          {list.status === "error" ? (
            <p className="py-3 text-center text-[12.5px] text-destructive">
              {t("autodiagnostic.error")}
            </p>
          ) : null}

          {list.status === "notFound" ? (
            <p className="py-3 text-[12.5px] text-muted-foreground">
              {t("autodiagnostic.notFound")}
            </p>
          ) : null}

          {list.status === "ok" && list.items.length === 0 ? (
            <p className="py-3 text-[12.5px] text-muted-foreground">
              {t("autodiagnostic.empty")}
            </p>
          ) : null}

          {list.status === "ok" && list.items.length > 0 ? (
            <>
              <div className="divide-y divide-border">
                {list.items.map((run) => (
                  <button
                    className="flex w-full cursor-pointer items-start justify-between gap-2 py-3 text-start transition-colors first:pt-0 hover:text-primary"
                    key={run.id}
                    onClick={() => setDialogRunId(run.id)}
                    type="button"
                  >
                    <div className="min-w-0 space-y-1 pe-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13.5px] text-muted-foreground">
                          {t("autodiagnostic.numberLabel")}{" "}
                          <strong className="font-semibold text-card-foreground tabular-nums">
                            {run.id}
                          </strong>
                        </span>
                        <DiagnosticStatusPill status={run.status} />
                      </div>
                      <h3 className="font-semibold text-[13.5px] text-card-foreground">
                        {runTitle(run, t)}
                      </h3>
                      <div className="text-[12px] text-muted-foreground">
                        {formatDiagnosticDate(run.started_at)} ·{" "}
                        {t("autodiagnostic.runIn")}{" "}
                        {t(sourceLabelKey[run.source])}
                      </div>
                    </div>
                    <span className="shrink-0 p-1 text-muted-foreground">
                      <ArrowRightIcon
                        aria-hidden="true"
                        className="size-4"
                        strokeWidth={2}
                      />
                    </span>
                  </button>
                ))}
              </div>

              {allActiveStuckCreated ? (
                <p className="pt-1 text-center text-[11.5px] text-amber-600 dark:text-amber-400">
                  {t("autodiagnostic.staleCreatedHint")}
                </p>
              ) : null}

              <div className="mt-1 flex items-center justify-between gap-2 pt-3">
                <button
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 py-1.5 font-medium text-[13px] text-card-foreground transition-colors hover:bg-muted/40"
                  onClick={() => load()}
                  type="button"
                >
                  <RefreshCwIcon
                    aria-hidden="true"
                    className="size-3.5 text-muted-foreground"
                    strokeWidth={2}
                  />
                  {t("autodiagnostic.update")}
                </button>
                <button
                  className="inline-flex items-center gap-1.5 font-medium text-[13px] text-card-foreground hover:underline"
                  onClick={() => setHistoryOpen(true)}
                  type="button"
                >
                  {t("autodiagnostic.fullHistory")}
                  <ArrowRightIcon
                    aria-hidden="true"
                    className="size-3.5"
                    strokeWidth={2}
                  />
                </button>
              </div>
            </>
          ) : null}
        </div>
      </PanelSection>

      {dialogRunId === null ? null : (
        <AutodiagnosticDialog
          contactId={contactId}
          conversationId={conversationId}
          expectedIdentityVersion={expectedIdentityVersion}
          key={JSON.stringify([
            workspaceId,
            contactId,
            conversationId,
            expectedIdentityVersion,
            dialogRunId,
          ])}
          onClose={() => setDialogRunId(null)}
          onTerminal={handleTerminal}
          runId={dialogRunId}
          workspaceId={workspaceId}
        />
      )}

      {historyOpen ? (
        <AutodiagnosticHistoryDialog
          contactId={contactId}
          conversationId={conversationId}
          expectedIdentityVersion={expectedIdentityVersion}
          key={expectedIdentityVersion}
          onClose={() => setHistoryOpen(false)}
          onOpenRun={(runId) => {
            setHistoryOpen(false)
            setDialogRunId(runId)
          }}
          workspaceId={workspaceId}
        />
      ) : null}
    </>
  )
}
