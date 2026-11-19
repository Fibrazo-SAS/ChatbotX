"use client"

import {
  AlertTriangleIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  ExternalLinkIcon,
  MonitorPlayIcon,
  WifiIcon,
  XIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"
import type { ReactNode } from "react"
import { toast } from "sonner"
import { useCopyToClipboard } from "usehooks-ts"
import type {
  SysbrazoAddon,
  SysbrazoClient,
  SysbrazoTvBox,
} from "../schema/sysbrazo-client"
import { sysbrazoInstallationUrl } from "../sysbrazo-config"
import {
  daysSince,
  formatIsoDisplay,
  formatSysbrazoDateDisplay,
  resolveAddonState,
  resolveInternetServiceState,
  type ServiceState,
} from "./format"
import { PanelSection } from "./panel-section"

const iconBoxClass: Record<ServiceState, string> = {
  active: "bg-primary/10 text-primary",
  expiring: "bg-amber-400/10 text-amber-700 dark:text-amber-200",
  suspended: "bg-destructive/10 text-destructive",
  inactive: "bg-muted text-muted-foreground",
}

const pillClass: Record<ServiceState, string> = {
  active: "border-primary/30 bg-primary/10 text-primary",
  expiring: "border-primary/30 bg-primary/10 text-primary",
  suspended: "border-destructive/35 bg-destructive/10 text-destructive",
  inactive: "border-border bg-muted/50 text-muted-foreground",
}

const LOST_STATUS_RE = /lost|perdido/
const RETIRO_STATUS_RE = /retir|withdrawal/

const stateLabelKey: Record<ServiceState, string> = {
  active: "serviceState.active",
  expiring: "serviceState.active",
  suspended: "serviceState.suspended",
  inactive: "serviceState.inactive",
}

const StatePill = ({ state }: { state: ServiceState }) => {
  const t = useTranslations("sysbrazoPanel")
  const Icon = state === "suspended" || state === "inactive" ? XIcon : CheckIcon
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold text-[10.5px] uppercase tracking-wide ${pillClass[state]}`}
    >
      <Icon aria-hidden="true" className="size-3 stroke-[2.5]" />
      {t(stateLabelKey[state])}
    </span>
  )
}

/** Píldora de estado de un TV Box (PERDIDO / EN RETIRO) según su status. */
const TvBoxStatusPill = ({ box }: { box: SysbrazoTvBox }) => {
  const t = useTranslations("sysbrazoPanel")
  const status = (box.status ?? "").toLowerCase()

  if (LOST_STATUS_RE.test(status)) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-destructive/35 bg-destructive/10 px-2.5 py-0.5 font-semibold text-[10.5px] text-destructive uppercase tracking-wide">
        <AlertTriangleIcon aria-hidden="true" className="size-3" />
        {t("services.lost")}
      </span>
    )
  }

  if (RETIRO_STATUS_RE.test(status)) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-0.5 font-semibold text-[10.5px] text-amber-700 uppercase tracking-wide dark:text-amber-200">
        <ClockIcon aria-hidden="true" className="size-3" />
        {t("services.retiro")}
      </span>
    )
  }

  return null
}

/** Fila inferior del TV Box: nombre + serial copiable + marca. */
const TvBoxRow = ({ box, index }: { box: SysbrazoTvBox; index: number }) => {
  const t = useTranslations("sysbrazoPanel")
  const [, copy] = useCopyToClipboard()

  const handleCopy = (serial: string) => {
    copy(serial).then(() => toast.success(t("serialCopied")))
  }

  const isLost = LOST_STATUS_RE.test((box.status ?? "").toLowerCase())

  return (
    <div className="border-border border-t bg-muted/40 px-4 py-2.5">
      <div className="flex items-center justify-between gap-2 text-[12.5px]">
        <div className="flex min-w-0 items-center">
          <span className="shrink-0 font-medium text-card-foreground">
            {t("services.tvBox")} {index + 1}
          </span>
          {box.serial_number ? (
            <>
              <span className="ms-2 truncate font-mono text-[11.5px] text-muted-foreground tabular-nums">
                {box.serial_number}
              </span>
              <button
                aria-label={t("serialCopied")}
                className="ms-1.5 inline-flex shrink-0 items-center rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
                onClick={() => handleCopy(box.serial_number as string)}
                type="button"
              >
                <CopyIcon
                  aria-hidden="true"
                  className="size-3.5"
                  strokeWidth={1.8}
                />
              </button>
            </>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <TvBoxStatusPill box={box} />
          {box.model ? (
            <span className="font-medium text-[12.5px] text-muted-foreground">
              {box.model}
            </span>
          ) : null}
        </div>
      </div>
      {isLost ? (
        <p className="mt-1 font-medium text-[11.5px] text-amber-700 dark:text-amber-200">
          {t("services.lostMessage")}
        </p>
      ) : null}
    </div>
  )
}

/** Celda de la grilla de detalle (label en mayúsculas + valor). */
const DetailCell = ({
  label,
  value,
  valueClass = "text-card-foreground",
}: {
  label: string
  value: ReactNode
  valueClass?: string
}) => (
  <div className="min-w-0">
    <p className="font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
      {label}
    </p>
    <p className={`mt-1 text-[14px] tabular-nums ${valueClass}`}>{value}</p>
  </div>
)

const NUMERIC_TOKEN_RE = /^\d+(?:[.,]\d+)?$/
const WHITESPACE_SPLIT_RE = /\s+/

/**
 * Resalta los números del tiempo restante y deja las unidades en gris, como la
 * card de Sysbrazo. Si el valor no trae números (por ejemplo «Sin dato»), se
 * muestra tal cual.
 */
const RemainingValue = ({ value }: { value: string }) => {
  const tokens = value.split(WHITESPACE_SPLIT_RE).filter(Boolean)
  if (!tokens.some((token) => NUMERIC_TOKEN_RE.test(token))) {
    return value
  }

  return (
    <>
      {(() => {
        let offset = 0
        return tokens.map((token) => {
          const key = offset
          offset += token.length + 1
          return (
            <span key={key}>
              {key > 0 ? " " : null}
              {NUMERIC_TOKEN_RE.test(token) ? (
                <span className="font-semibold">{token}</span>
              ) : (
                <span className="font-normal text-muted-foreground">
                  {token}
                </span>
              )}
            </span>
          )
        })
      })()}
    </>
  )
}

/** Píldora "A DESIGNAR CUADRILLA" (instalación en curso). */
const CrewPill = () => {
  const t = useTranslations("sysbrazoPanel")
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-0.5 font-semibold text-[10.5px] text-amber-700 uppercase tracking-wide dark:text-amber-200">
      <ClockIcon aria-hidden="true" className="size-3" />
      {t("services.crewPill")}
    </span>
  )
}

/** Fila de una suscripción add-on (estado y saldo propios). */
const AddonRow = ({ addon }: { addon: SysbrazoAddon }) => {
  const t = useTranslations("sysbrazoPanel")
  const state = resolveAddonState(addon)

  const detailGrid = (() => {
    if (state === "suspended") {
      const days = daysSince(addon.suspended_at)
      return (
        <div className="grid @min-[13rem]:grid-cols-2 grid-cols-1 gap-x-4 gap-y-2.5">
          <DetailCell
            label={t("services.suspendedLabel")}
            value={days == null ? t("noData") : t("services.daysAgo", { days })}
            valueClass="font-medium text-destructive"
          />
          <DetailCell
            label={t("services.sinceLabel")}
            value={formatIsoDisplay(addon.suspended_at) || t("noData")}
            valueClass="text-muted-foreground"
          />
        </div>
      )
    }

    return (
      <div className="grid @min-[13rem]:grid-cols-2 grid-cols-1 gap-x-4 gap-y-2.5">
        <DetailCell
          label={t("services.remainingTime")}
          value={
            addon.balance_days == null ? (
              t("noData")
            ) : (
              <RemainingValue
                value={t("services.balanceDays", { days: addon.balance_days })}
              />
            )
          }
          valueClass={
            state === "expiring"
              ? "font-medium text-amber-700 dark:text-amber-200"
              : "text-card-foreground"
          }
        />
        <DetailCell
          label={t("services.cutoffDate")}
          value={formatIsoDisplay(addon.balance_expires_at) || t("noData")}
          valueClass="text-muted-foreground"
        />
      </div>
    )
  })()

  return (
    <div className="border-border border-t p-4">
      <div className="flex items-start gap-3.5">
        <div
          className={`flex size-12 shrink-0 items-center justify-center rounded-2xl ${iconBoxClass[state]}`}
        >
          <MonitorPlayIcon aria-hidden="true" className="size-6" />
        </div>
        <div className="@container min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 pb-3.5">
            <span className="min-w-0 truncate font-bold text-[16px] text-card-foreground">
              {addon.name || t("services.addon")}
            </span>
            <StatePill state={state} />
          </div>
          {detailGrid}
        </div>
      </div>
    </div>
  )
}

/**
 * Sección "Servicios" del panel: Internet y TV con caja de ícono, píldora de
 * estado y grilla de metadatos (tiempo restante / fecha de corte, o suspendido
 * / desde), más sub-filas de TV Box con serial copiable y marca. Si el cliente
 * no tiene servicios contratados (lead), muestra el bloque "Sin servicio
 * contratado".
 */
export const ServicesBlock = ({
  baseUrl,
  client,
}: {
  baseUrl?: string
  client: SysbrazoClient
}) => {
  const t = useTranslations("sysbrazoPanel")

  const internetState = resolveInternetServiceState(client)
  const balance = client.balance
  const hasInternet = Boolean(client.internet_plan?.trim())
  const hasTv = Boolean(client.tv_plan?.trim())
  const isLead = !(hasInternet || hasTv)
  const tvBoxes = client.tv_boxes ?? []
  const addons = client.addon_subscriptions ?? []

  const installationStatus = (client.installation_status ?? "").toLowerCase()
  const isUninstall = installationStatus.includes("desinstalar")
  const isCrewPending =
    installationStatus.includes("designar") ||
    installationStatus.includes("curso")

  const remaining = balance?.timeRemainingLabel
  const cutoff = balance?.dateToExpire
    ? formatSysbrazoDateDisplay(balance.dateToExpire)
    : null
  const daysSuspended = balance?.daysSuspended

  const detailGrid = (() => {
    if (internetState === "suspended") {
      return (
        <div className="grid @min-[13rem]:grid-cols-2 grid-cols-1 gap-x-4 gap-y-2.5">
          <DetailCell
            label={t("services.suspendedLabel")}
            value={
              daysSuspended == null
                ? t("noData")
                : t("suspendedAgo", { days: daysSuspended })
            }
            valueClass="font-medium text-destructive"
          />
          <DetailCell
            label={t("services.sinceLabel")}
            value={cutoff ?? t("services.noDateRegistered")}
            valueClass="text-muted-foreground"
          />
        </div>
      )
    }

    return (
      <div className="grid @min-[13rem]:grid-cols-2 grid-cols-1 gap-x-4 gap-y-2.5">
        <DetailCell
          label={t("services.remainingTime")}
          value={remaining ? <RemainingValue value={remaining} /> : t("noData")}
          valueClass={
            internetState === "expiring"
              ? "font-medium text-amber-700 dark:text-amber-200"
              : "text-card-foreground"
          }
        />
        <DetailCell
          label={t("services.cutoffDate")}
          value={cutoff ?? t("noData")}
          valueClass="text-muted-foreground"
        />
      </div>
    )
  })()

  return (
    <PanelSection
      actions={
        baseUrl ? (
          <a
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 font-medium text-[12.5px] text-primary-foreground shadow-2xs transition-colors hover:bg-primary/90"
            href={sysbrazoInstallationUrl(baseUrl, String(client.id))}
            rel="noopener noreferrer"
            target="_blank"
          >
            <ExternalLinkIcon
              aria-hidden="true"
              className="size-3.5"
              strokeWidth={2}
            />
            {t("services.goToSysbrazo")}
          </a>
        ) : null
      }
      defaultOpen
      title={t("services.title")}
    >
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {isLead ? (
          <div className="space-y-2 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[10.5px] text-muted-foreground uppercase tracking-wider">
                {t("services.leadTitle")}
              </span>
              <span className="rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-0.5 font-semibold text-[10.5px] text-amber-700 uppercase tracking-wide dark:text-amber-200">
                {t("services.leadPending")}
              </span>
            </div>
            <p className="font-medium text-[13px] text-muted-foreground">
              {t("services.leadMessage")}
            </p>
            <hr className="border-border" />
            <p className="font-medium text-[13px] text-muted-foreground">
              {t("services.noContract")}
            </p>
          </div>
        ) : (
          <>
            {isUninstall ? (
              <div className="border-border border-b px-4 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    {t("services.salidaLabel")}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-0.5 font-semibold text-[10.5px] text-amber-700 uppercase tracking-wide dark:text-amber-200">
                    <ClockIcon aria-hidden="true" className="size-3" />
                    {t("services.uninstallPill")}
                  </span>
                </div>
                <p className="mt-1 font-medium text-[12.5px] text-muted-foreground">
                  {t("services.uninstallMessage")}
                </p>
              </div>
            ) : null}

            {hasInternet ? (
              <div className="p-4">
                <div className="flex items-start gap-3.5">
                  <div
                    className={`flex size-12 shrink-0 items-center justify-center rounded-2xl ${iconBoxClass[internetState]}`}
                  >
                    <WifiIcon aria-hidden="true" className="size-6" />
                  </div>
                  <div className="@container min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 pb-3.5">
                      <span className="min-w-0 truncate font-bold text-[16px] text-card-foreground">
                        {client.internet_plan}
                      </span>
                      {isCrewPending ? (
                        <CrewPill />
                      ) : (
                        <StatePill state={internetState} />
                      )}
                    </div>
                    {isCrewPending ? null : detailGrid}
                  </div>
                </div>
              </div>
            ) : null}

            {hasTv ? (
              <div className="flex items-center justify-between gap-2 border-border border-t px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className={`flex size-12 shrink-0 items-center justify-center rounded-2xl ${iconBoxClass[internetState]}`}
                  >
                    <MonitorPlayIcon aria-hidden="true" className="size-6" />
                  </div>
                  <span className="min-w-0 truncate font-bold text-[16px] text-card-foreground">
                    {client.tv_plan}
                  </span>
                </div>
                {isCrewPending ? (
                  <CrewPill />
                ) : (
                  <StatePill state={internetState} />
                )}
              </div>
            ) : null}

            {hasTv
              ? tvBoxes.map((box, index) => (
                  <TvBoxRow
                    box={box}
                    index={index}
                    key={box.id ?? box.serial_number ?? index}
                  />
                ))
              : null}

            {addons.map((addon) => (
              <AddonRow addon={addon} key={addon.id ?? addon.name} />
            ))}
          </>
        )}
      </div>
    </PanelSection>
  )
}
