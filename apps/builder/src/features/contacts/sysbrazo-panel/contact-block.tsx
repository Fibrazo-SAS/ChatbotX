"use client"

import {
  AlertTriangleIcon,
  CheckIcon,
  CircleDashedIcon,
  CopyIcon,
  MailIcon,
  PhoneIcon,
  RotateCwIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { useCopyToClipboard } from "usehooks-ts"
import type {
  SysbrazoClient,
  SysbrazoContactValidations,
} from "../schema/sysbrazo-client"
import type { SysbrazoContactValidationField } from "../schema/sysbrazo-support"
import { formatPhoneDisplay } from "./format"
import { PanelSection } from "./panel-section"

type ValidationStatus = "validated" | "pending" | "notValidated"

type Validation = SysbrazoContactValidations[keyof SysbrazoContactValidations]

type PhoneCountry = "ar" | "co"

/**
 * Valor nuevo propuesto que espera validación (`pending_value` de Sysbrazo):
 * para teléfonos `{ number, prefix }`, para correo `{ email }`.
 */
const resolvePendingValue = (
  validation: Validation | undefined,
): string | null => {
  const pending = validation?.pending_value
  if (!pending || typeof pending !== "object") {
    return null
  }
  const { email, number, prefix } = pending as {
    email?: unknown
    number?: unknown
    prefix?: unknown
  }
  if (typeof email === "string" && email.trim() !== "") {
    return email.trim()
  }
  if (typeof number === "string" && number.trim() !== "") {
    const prefixLabel = typeof prefix === "string" ? prefix.trim() : ""
    return `${prefixLabel} ${number.trim()}`.trim()
  }
  return null
}

/** Píldora del mockup: verde "✓ VALIDADO" / ámbar "⚠ PENDIENTE" / gris "○ SIN VALIDAR". */
const ValidationPill = ({ status }: { status: ValidationStatus }) => {
  const t = useTranslations("sysbrazoPanel")
  if (status === "validated") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-semibold text-[10.5px] text-primary uppercase tracking-wide">
        <CheckIcon aria-hidden="true" className="size-3 stroke-[2.5]" />
        {t("validation.validated")}
      </span>
    )
  }
  if (status === "pending") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-0.5 font-semibold text-[10.5px] text-amber-700 uppercase tracking-wide dark:text-amber-200">
        <AlertTriangleIcon aria-hidden="true" className="size-3 stroke-[2.2]" />
        {t("validation.pending")}
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/50 px-2.5 py-0.5 font-semibold text-[10.5px] text-muted-foreground uppercase tracking-wide">
      <CircleDashedIcon aria-hidden="true" className="size-3" />
      {t("validation.notValidated")}
    </span>
  )
}

/** Bandera circular de 18px del mockup, alineada con el teléfono. */
const CountryFlag = ({ country }: { country: PhoneCountry }) => (
  <span
    className="inline-flex h-[18px] w-[18px] shrink-0 flex-col overflow-hidden rounded-full ring-1 ring-black/10"
    title={country === "ar" ? "Argentina (+54)" : "Colombia (+57)"}
  >
    {country === "ar" ? (
      <>
        <span className="h-1/3 w-full bg-[#74ACDF]" />
        <span className="flex h-1/3 w-full items-center justify-center bg-white">
          <span className="size-[3.5px] rounded-full bg-[#F6B40E]" />
        </span>
        <span className="h-1/3 w-full bg-[#74ACDF]" />
      </>
    ) : (
      <>
        <span className="h-1/2 w-full bg-[#FCD116]" />
        <span className="h-1/4 w-full bg-[#003893]" />
        <span className="h-1/4 w-full bg-[#CE1126]" />
      </>
    )}
  </span>
)

/** `alt_phone_prefix` llega como "57" / "+57" / null. */
const resolveCountryFromPrefix = (
  prefix: string | null | undefined,
): PhoneCountry | null => {
  const digits = (prefix ?? "").replace(/\D/g, "")
  if (digits.startsWith("54")) {
    return "ar"
  }
  if (digits.startsWith("57")) {
    return "co"
  }
  return null
}

const formatPhonePrefix = (prefix: string | null | undefined): string => {
  const digits = (prefix ?? "").replace(/\D/g, "")
  return digits ? `+${digits}` : ""
}

/**
 * Sección "Contacto" del panel: filas de dos líneas — arriba label con ícono +
 * píldora de validación, abajo valor con bandera y copiar al portapapeles.
 * Estado de validación desde `contact_validations` de Sysbrazo.
 */
export const ContactBlock = ({
  client,
  onResend,
  allowResend = true,
}: {
  client: SysbrazoClient
  /** Resends the pending validation; resolves true when the link went out. */
  onResend: (field: SysbrazoContactValidationField) => Promise<boolean>
  allowResend?: boolean
}) => {
  const t = useTranslations("sysbrazoPanel")
  const [, copy] = useCopyToClipboard()
  const [resendingField, setResendingField] =
    useState<SysbrazoContactValidationField | null>(null)
  const [copiedRow, setCopiedRow] = useState<string | null>(null)
  const copiedTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const contextSeq = useRef(0)

  useEffect(
    () => () => {
      contextSeq.current += 1
      if (copiedTimeoutRef.current) {
        clearTimeout(copiedTimeoutRef.current)
      }
    },
    [],
  )

  const altPrefix = formatPhonePrefix(client.alt_phone_prefix)

  const rows: Array<{
    key: string
    icon: typeof PhoneIcon
    label: string
    country: PhoneCountry | null
    value: string
    copyValue: string | null
    status: ValidationStatus
    pendingValue: string | null
    field: SysbrazoContactValidationField
  }> = [
    {
      key: "primary",
      icon: PhoneIcon,
      label: t("contact.primary"),
      // El payload no expone prefijo del principal: es el número nacional.
      country: "co",
      value: formatPhoneDisplay(client.primary_phone),
      copyValue: client.primary_phone?.trim() || null,
      field: "phone_number",
      // El principal refleja su estado de validación real: si Sysbrazo marca
      // el número actual como validado, muestra VALIDADO aunque exista un
      // cambio pendiente de validar (el pendiente es el NUEVO número).
      status:
        client.primary_phone_validated === true
          ? "validated"
          : (client.contact_validations?.phone_number?.status ??
            "notValidated"),
      pendingValue: resolvePendingValue(
        client.contact_validations?.phone_number,
      ),
    },
    {
      key: "alternate",
      icon: PhoneIcon,
      label: t("contact.alternate"),
      country: resolveCountryFromPrefix(client.alt_phone_prefix),
      value: [altPrefix, formatPhoneDisplay(client.alt_phone)]
        .filter(Boolean)
        .join(" "),
      copyValue: client.alt_phone?.trim() || null,
      field: "phone_number_alt",
      status:
        client.contact_validations?.phone_number_alt?.status ?? "notValidated",
      pendingValue: resolvePendingValue(
        client.contact_validations?.phone_number_alt,
      ),
    },
    {
      key: "email",
      icon: MailIcon,
      label: t("contact.email"),
      country: null,
      value: client.email?.trim() ?? "",
      copyValue: client.email?.trim() || null,
      field: "email",
      status: client.contact_validations?.email?.status ?? "notValidated",
      pendingValue: resolvePendingValue(client.contact_validations?.email),
    },
  ]

  const handleCopy = (key: string, value: string) => {
    copy(value.replace(/\s/g, "")).then((copied) => {
      if (!copied) {
        return
      }
      if (copiedTimeoutRef.current) {
        clearTimeout(copiedTimeoutRef.current)
      }
      setCopiedRow(key)
      copiedTimeoutRef.current = setTimeout(() => {
        setCopiedRow((current) => (current === key ? null : current))
      }, 1600)
    })
  }

  const handleResend = async (field: SysbrazoContactValidationField) => {
    const seq = contextSeq.current
    setResendingField(field)
    const sent = await onResend(field)
    if (contextSeq.current !== seq) {
      return
    }
    setResendingField(null)
    if (sent) {
      toast.success(t("validation.resendSuccess"))
    } else {
      toast.error(t("validation.resendError"))
    }
  }

  return (
    <PanelSection defaultOpen title={t("contact.title")}>
      <div className="space-y-3.5">
        {rows.map((row) => (
          <div className="space-y-1" key={row.key}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                <row.icon
                  aria-hidden="true"
                  className="size-3.5 shrink-0"
                  strokeWidth={1.8}
                />
                <span>{row.label}</span>
              </div>
              <ValidationPill status={row.status} />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {row.country ? <CountryFlag country={row.country} /> : null}
                <span className="truncate font-normal text-[15px] text-card-foreground tabular-nums">
                  {row.value || (
                    <span className="font-normal text-[13px] text-muted-foreground">
                      {t("noData")}
                    </span>
                  )}
                </span>
              </div>
              {row.copyValue ? (
                <button
                  aria-label={row.label}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
                  onClick={() => handleCopy(row.key, row.copyValue as string)}
                  title={row.label}
                  type="button"
                >
                  {copiedRow === row.key ? (
                    <>
                      <CheckIcon
                        aria-hidden="true"
                        className="size-3.5 text-primary"
                      />
                      <span className="font-medium text-[11px] text-primary">
                        {t("copied")}
                      </span>
                    </>
                  ) : (
                    <CopyIcon
                      aria-hidden="true"
                      className="size-4"
                      strokeWidth={1.75}
                    />
                  )}
                </button>
              ) : null}
            </div>

            {row.status === "pending" && row.pendingValue ? (
              <p className="flex items-start gap-1.5 rounded-[8px] bg-amber-400/10 px-2 py-1 font-medium text-[11px] text-amber-700 dark:text-amber-200">
                <AlertTriangleIcon
                  aria-hidden="true"
                  className="mt-px size-3 shrink-0"
                />
                <span>
                  {t("validation.pendingChange", { value: row.pendingValue })}
                </span>
              </p>
            ) : null}

            {allowResend && row.status === "pending" ? (
              <button
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/35 px-3 py-1 font-medium text-[11px] text-card-foreground transition-colors hover:bg-muted disabled:opacity-60"
                disabled={resendingField !== null}
                onClick={() => handleResend(row.field)}
                type="button"
              >
                <RotateCwIcon
                  aria-hidden="true"
                  className={`size-3 ${resendingField === row.field ? "animate-spin" : ""}`}
                />
                {resendingField === row.field
                  ? t("validation.resending")
                  : t("validation.resend")}
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </PanelSection>
  )
}
