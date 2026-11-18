"use client"

import { RefreshCwIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import type {
  SysbrazoOnuPower,
  SysbrazoOnuStatus,
} from "../schema/sysbrazo-client"
import { formatIsoDisplay } from "./format"
import { PanelSection } from "./panel-section"

/**
 * Bloque "Estado ONU" (tickets #15467 / #15923). Se carga aparte y asíncrono
 * del resto del panel (`include_onu`): mientras llega muestra un skeleton
 * dentro de la sección colapsable. Va entre Autodiagnóstico y Tickets, y
 * espeja el mockup del panel: estado como etiqueta en la cabecera (UP en
 * verde), refresco icon-only que re-consulta con `force_onu`, y grilla de
 * tres columnas con RX Power (DN), RX Power (UP), TX Power (UP), Uptime,
 * OLT, Puerto, Board y Equipos conectados. Las tres potencias se muestran en
 * verde; con la ONU caída se listan los tags de `registrationStates` y el
 * diagnóstico offline (OLT/Puerto/Board/Última caída).
 */

type OnuState = "up" | "down" | "los" | "unknown"

const statePillClass: Record<OnuState, string> = {
  up: "border-primary/40 bg-primary/10 text-primary dark:border-primary/40 dark:bg-primary/10 dark:text-primary",
  down: "border-destructive/35 bg-destructive/10 text-destructive dark:border-destructive/40 dark:bg-destructive/12 dark:text-destructive",
  los: "border-destructive/35 bg-destructive/10 text-destructive dark:border-destructive/40 dark:bg-destructive/12 dark:text-destructive",
  unknown:
    "border-border bg-muted text-muted-foreground dark:border-border dark:bg-muted dark:text-muted-foreground",
}

const stateLabelKey: Record<OnuState, string> = {
  up: "onu.stateUp",
  down: "onu.stateDown",
  los: "onu.stateLos",
  unknown: "onu.stateUnknown",
}

const resolveOnuState = (state: string | null | undefined): OnuState => {
  if (state === "up") {
    return "up"
  }
  if (state === "down") {
    return "down"
  }
  if (state === "los") {
    return "los"
  }
  return "unknown"
}

/** Celda métrica del grid: card chica centrada, label arriba y valor abajo. */
const MetricCell = ({
  label,
  value,
  highlight,
}: {
  label: string
  value: string | null
  /** Potencias: se muestran en verde como en el mockup del panel. */
  highlight?: boolean
}) => {
  if (!value) {
    return null
  }

  return (
    <div className="flex min-w-0 flex-col items-center justify-center rounded-lg bg-muted/60 px-2 py-2.5 text-center dark:bg-muted/40">
      <span className="font-medium text-[9.5px] text-muted-foreground uppercase leading-tight tracking-wide">
        {label}
      </span>
      <span
        className={`mt-1 truncate font-semibold text-[12.5px] tabular-nums ${
          highlight ? "text-primary" : "text-card-foreground"
        }`}
      >
        {value}
      </span>
    </div>
  )
}

/** Celda skeleton mientras la ONU se consulta (mismo layout centrado). */
const MetricSkeleton = () => (
  <div className="flex animate-pulse flex-col items-center justify-center gap-1.5 rounded-lg bg-muted/60 px-2 py-2.5 dark:bg-muted/40">
    <div className="h-1.5 w-12 rounded bg-muted" />
    <div className="h-3 w-14 rounded bg-muted" />
  </div>
)

const powerValue = (
  power: SysbrazoOnuPower | null | undefined,
): string | null => power?.value?.trim() || null

export const OnuBlock = ({
  onu,
  refreshing,
  onRefresh,
}: {
  onu: SysbrazoOnuStatus | null | undefined
  refreshing?: boolean
  onRefresh?: () => void
}) => {
  const t = useTranslations("sysbrazoPanel")
  const state = resolveOnuState(onu?.state ?? null)
  const isOnline = state === "up"
  const isLoading = onu === undefined
  const registrationStates = onu?.registrationStates ?? []

  return (
    <PanelSection
      actions={
        <>
          {isLoading ? null : (
            <span
              aria-live="polite"
              className={`rounded-full border px-2.5 py-0.5 font-semibold text-[11px] tracking-wide ${statePillClass[state]}`}
            >
              {t(stateLabelKey[state])}
            </span>
          )}
          <button
            aria-label={t("onu.refresh")}
            className="inline-flex size-7 items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60"
            disabled={refreshing || isLoading}
            onClick={onRefresh}
            title={t("onu.refresh")}
            type="button"
          >
            <RefreshCwIcon
              aria-hidden="true"
              className={`size-3.5 ${refreshing ? "animate-spin" : ""}`}
            />
          </button>
        </>
      }
      title={t("onu.title")}
    >
      <div className="space-y-3">
        {isLoading ? (
          <div className="space-y-2">
            <p className="flex items-center justify-center gap-1.5 font-medium text-muted-foreground text-xs">
              <RefreshCwIcon
                aria-hidden="true"
                className="size-3.5 animate-spin"
              />
              {t("onu.loading")}
            </p>
            <div className="grid grid-cols-3 gap-2 max-[299px]:grid-cols-1">
              <MetricSkeleton />
              <MetricSkeleton />
              <MetricSkeleton />
              <MetricSkeleton />
              <MetricSkeleton />
              <MetricSkeleton />
            </div>
          </div>
        ) : null}

        {!isLoading && onu ? (
          <div className="space-y-2.5">
            {!isOnline && registrationStates.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1">
                {registrationStates.map((s) => (
                  <span
                    className="rounded-full bg-destructive/10 px-2 py-0.5 font-bold text-[10px] text-destructive uppercase tracking-wide dark:bg-destructive/12 dark:text-destructive"
                    key={s}
                  >
                    {s}
                  </span>
                ))}
              </div>
            ) : null}

            {isOnline ? (
              <div className="grid grid-cols-3 gap-2 max-[299px]:grid-cols-1">
                <MetricCell
                  highlight
                  label={t("onu.rxDown")}
                  value={powerValue(onu.rxPower)}
                />
                <MetricCell
                  highlight
                  label={t("onu.rxUp")}
                  value={powerValue(onu.upstreamPower)}
                />
                <MetricCell
                  highlight
                  label={t("onu.txUp")}
                  value={powerValue(onu.txPower)}
                />
                <MetricCell
                  label={t("onu.uptimeLabel")}
                  value={onu.uptime?.trim() || null}
                />
                <MetricCell
                  label={t("onu.oltLabel")}
                  value={onu.olt?.trim() || null}
                />
                <MetricCell
                  label={t("onu.portLabel")}
                  value={onu.port == null ? null : String(onu.port)}
                />
                <MetricCell
                  label={t("onu.boardLabel")}
                  value={onu.board == null ? null : String(onu.board)}
                />
                <MetricCell
                  label={t("onu.connectedDevicesLabel")}
                  value={
                    onu.connectedDevices == null
                      ? null
                      : String(onu.connectedDevices)
                  }
                />
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2 max-[299px]:grid-cols-1">
                <MetricCell
                  label={t("onu.oltLabel")}
                  value={onu.olt?.trim() || null}
                />
                <MetricCell
                  label={t("onu.portLabel")}
                  value={onu.port == null ? null : String(onu.port)}
                />
                <MetricCell
                  label={t("onu.boardLabel")}
                  value={onu.board == null ? null : String(onu.board)}
                />
                <MetricCell
                  label={t("onu.lastDownLabel")}
                  value={
                    onu.lastDownTime ? formatIsoDisplay(onu.lastDownTime) : null
                  }
                />
              </div>
            )}
          </div>
        ) : null}

        {isLoading || onu ? null : (
          <p className="text-muted-foreground text-xs">{t("onu.noData")}</p>
        )}
      </div>
    </PanelSection>
  )
}
