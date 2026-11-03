"use client"

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chatbotx.io/ui/components/ui/collapsible"
import {
  AlertTriangleIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleDashedIcon,
  CopyIcon,
  MailIcon,
  PhoneIcon,
  RotateCwIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"
import { useState } from "react"
import { toast } from "sonner"
import { useCopyToClipboard } from "usehooks-ts"
import type {
  SysbrazoClient,
  SysbrazoContactValidations,
} from "../schema/sysbrazo-client"
import type { SysbrazoContactValidationField } from "../schema/sysbrazo-support"
import { formatPhoneDisplay } from "./format"

type ValidationStatus = "validated" | "pending" | "notValidated"

type Validation = SysbrazoContactValidations[keyof SysbrazoContactValidations]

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

/** Píldora del mockup: emerald "✓ VALIDADO" / ámbar "⚠ PENDIENTE" / gris "○ SIN VALIDAR". */
const ValidationPill = ({ status }: { status: ValidationStatus }) => {
  const t = useTranslations("sysbrazoPanel")
  if (status === "validated") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-primary/45 bg-primary/10 px-2.5 py-0.5 font-bold text-[11px] text-primary uppercase tracking-wide">
        <CheckIcon aria-hidden="true" className="size-3 stroke-[3]" />
        {t("validation.validated")}
      </span>
    )
  }
  if (status === "pending") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/45 bg-amber-400/10 px-2.5 py-0.5 font-bold text-[11px] text-amber-700 uppercase tracking-wide dark:text-amber-200">
        <AlertTriangleIcon aria-hidden="true" className="size-3" />
        {t("validation.pending")}
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/35 px-2.5 py-0.5 font-bold text-[11px] text-muted-foreground uppercase tracking-wide dark:border-border dark:bg-muted dark:text-muted-foreground">
      <CircleDashedIcon aria-hidden="true" className="size-3" />
      {t("validation.notValidated")}
    </span>
  )
}

/**
 * Sección "Contacto" (mockup del ticket): filas de dos líneas — arriba label
 * con ícono + píldora de validación, abajo valor + copiar — separadas por
 * borde sutil. Estado de validación desde `contact_validations` de Sysbrazo.
 */
export const ContactBlock = ({
  client,
  onResend,
}: {
  client: SysbrazoClient
  /** Resends the pending validation; resolves true when the link went out. */
  onResend: (field: SysbrazoContactValidationField) => Promise<boolean>
}) => {
  const t = useTranslations("sysbrazoPanel")
  const [, copy] = useCopyToClipboard()
  const [resendingField, setResendingField] =
    useState<SysbrazoContactValidationField | null>(null)

  const rows: Array<{
    icon: typeof PhoneIcon
    label: string
    value: string
    copyValue: string | null
    copyToast: string
    status: ValidationStatus
    pendingValue: string | null
    field: SysbrazoContactValidationField
  }> = [
    {
      icon: PhoneIcon,
      label: t("contact.primary"),
      value: formatPhoneDisplay(client.primary_phone),
      copyValue: client.primary_phone?.trim() || null,
      copyToast: t("phoneCopied"),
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
      icon: PhoneIcon,
      label: t("contact.alternate"),
      value: formatPhoneDisplay(client.alt_phone),
      copyValue: client.alt_phone?.trim() || null,
      copyToast: t("phoneCopied"),
      field: "phone_number_alt",
      status:
        client.contact_validations?.phone_number_alt?.status ?? "notValidated",
      pendingValue: resolvePendingValue(
        client.contact_validations?.phone_number_alt,
      ),
    },
    {
      icon: MailIcon,
      label: t("contact.email"),
      value: client.email?.trim() ?? "",
      copyValue: client.email?.trim() || null,
      copyToast: t("emailCopied"),
      field: "email",
      status: client.contact_validations?.email?.status ?? "notValidated",
      pendingValue: resolvePendingValue(client.contact_validations?.email),
    },
  ]

  const handleCopy = (value: string, toastKey: string) => {
    copy(value.replace(/\s/g, "")).then(() => toast.success(toastKey))
  }

  const handleResend = async (field: SysbrazoContactValidationField) => {
    setResendingField(field)
    const sent = await onResend(field)
    setResendingField(null)
    if (sent) {
      toast.success(t("validation.resendSuccess"))
    } else {
      toast.error(t("validation.resendError"))
    }
  }

  return (
    <section className="mx-4 mt-4 mb-4 overflow-hidden rounded-2xl border border-border bg-card shadow-sm dark:border-border dark:bg-card">
      <Collapsible defaultOpen>
        <CollapsibleTrigger className="group flex w-full cursor-pointer select-none items-center justify-between border-border border-b px-4 py-3 hover:bg-muted/35 dark:border-border dark:hover:bg-muted">
          <span className="font-bold text-foreground text-sm tracking-wide dark:text-foreground">
            {t("contact.title")}
          </span>
          <ChevronDownIcon
            aria-hidden="true"
            className="size-4 text-muted-foreground transition-transform group-data-[panel-open]:rotate-180 dark:text-muted-foreground"
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="space-y-3 bg-muted/35 px-4 py-4 text-xs dark:bg-muted/50">
            {rows.map((row, index) => (
              <div
                className={
                  index > 0
                    ? "space-y-1 border-border border-t pt-3 dark:border-border"
                    : "space-y-1"
                }
                key={row.label}
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-muted-foreground dark:text-muted-foreground">
                    <row.icon aria-hidden="true" className="size-3.5" />
                    {row.label}
                  </span>
                  <ValidationPill status={row.status} />
                </div>
                <div className="flex items-center justify-between ps-5 font-semibold text-foreground dark:text-foreground">
                  <span className="truncate pe-2">
                    {row.value || (
                      <span className="font-normal text-muted-foreground">
                        {t("noData")}
                      </span>
                    )}
                  </span>
                  {row.copyValue ? (
                    <button
                      aria-label={row.copyToast}
                      className="shrink-0 text-muted-foreground transition-colors hover:text-muted-foreground dark:text-muted-foreground dark:hover:text-foreground"
                      onClick={() =>
                        handleCopy(row.copyValue as string, row.copyToast)
                      }
                      type="button"
                    >
                      <CopyIcon aria-hidden="true" className="size-3.5" />
                    </button>
                  ) : null}
                </div>
                {row.status === "pending" && row.pendingValue ? (
                  <p className="flex items-start gap-1.5 rounded-md bg-amber-400/10 px-2 py-1 ps-5 font-medium text-[11px] text-amber-700 dark:text-amber-200">
                    <AlertTriangleIcon
                      aria-hidden="true"
                      className="mt-px size-3 shrink-0"
                    />
                    <span>
                      {t("validation.pendingChange", {
                        value: row.pendingValue,
                      })}
                    </span>
                  </p>
                ) : null}
                {row.status === "pending" ? (
                  <button
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/35 px-3 py-1.5 font-medium text-[11px] text-foreground transition-colors hover:bg-muted disabled:opacity-60 dark:border-border dark:bg-muted dark:text-foreground"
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
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}
