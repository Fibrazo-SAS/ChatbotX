"use client"

import {
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  Loader2Icon,
  SearchIcon,
  UserRoundXIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"
import {
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react"
import { useCopyToClipboard } from "usehooks-ts"
import { client } from "@/lib/orpc/orpc"
import type {
  SysbrazoClient,
  SysbrazoConversationLookupResponse,
  SysbrazoOnuStatus,
} from "../schema/sysbrazo-client"
import type { SysbrazoContactValidationField } from "../schema/sysbrazo-support"
import type { argentinaDocumentTypes } from "../sysbrazo-config"
import { AutodiagnosticBlock } from "./autodiagnostic-block"
import { ContactBlock } from "./contact-block"
import {
  formatDocumentWithThousands,
  formatLastSession,
  shortenDocumentType,
} from "./format"
import { MultimediaBlock } from "./multimedia-block"
import { NotesBlock } from "./notes-block"
import { OnuBlock } from "./onu-block"
import { PanelSection } from "./panel-section"
import { ServicesBlock } from "./services-block"
import { TicketsBlock } from "./tickets-block"

type DocumentType =
  | "nationalId"
  | "foreignId"
  | "taxId"
  | "passport"
  | (typeof argentinaDocumentTypes)[number]
type DocumentCountrySelection = "auto" | "AR" | "CO"

/** Card "no registra como cliente": skeleton de la card principal en grande. */
const NotRegisteredCard = () => {
  const t = useTranslations("sysbrazoPanel")

  return (
    <div className="mx-4 my-3 rounded-[10px] border border-border bg-muted/40">
      <div className="flex flex-col items-center gap-3 px-6 py-10">
        <div className="flex size-14 items-center justify-center rounded-full bg-muted ring-8 ring-muted">
          <UserRoundXIcon
            aria-hidden="true"
            className="size-6 text-muted-foreground/50"
          />
        </div>
        <p className="font-semibold text-card-foreground text-sm">
          {t("notRegistered")}
        </p>
        <p className="max-w-52 text-center font-medium text-muted-foreground text-xs">
          {t("notRegisteredHint")}
        </p>
      </div>
    </div>
  )
}

const InactiveContextCard = () => {
  const t = useTranslations("sysbrazoPanel")

  return (
    <div className="mx-4 my-3 rounded-[10px] border border-border bg-muted/40">
      <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
        <UserRoundXIcon
          aria-hidden="true"
          className="size-6 text-muted-foreground/50"
        />
        <p className="font-semibold text-card-foreground text-sm">
          {t("inactive.title")}
        </p>
        <p className="max-w-52 font-medium text-muted-foreground text-xs">
          {t("inactive.hint")}
        </p>
      </div>
    </div>
  )
}

const normalizeInteractionDate = (
  value: Date | string | null | undefined,
): Date | null => {
  if (!value) {
    return null
  }
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

const SysbrazoClientHeader = ({
  client,
  lastInteractionAt,
}: {
  client: SysbrazoClient
  lastInteractionAt?: Date | string | null
}) => {
  const t = useTranslations("sysbrazoPanel")
  const [, copy] = useCopyToClipboard()
  const [copiedDocument, setCopiedDocument] = useState(false)
  const copiedDocumentTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  )
  const documentId = client.document_id
    ? formatDocumentWithThousands(client.document_id)
    : null
  const documentType = shortenDocumentType(client.document_type)
  const lastSession = formatLastSession(
    lastInteractionAt ? new Date(lastInteractionAt) : null,
  )

  useEffect(
    () => () => {
      if (copiedDocumentTimeoutRef.current) {
        clearTimeout(copiedDocumentTimeoutRef.current)
      }
    },
    [],
  )

  const handleCopyDocument = () => {
    if (!documentId) {
      return
    }
    copy(String(client.document_id)).then((copied) => {
      if (!copied) {
        return
      }
      if (copiedDocumentTimeoutRef.current) {
        clearTimeout(copiedDocumentTimeoutRef.current)
      }
      setCopiedDocument(true)
      copiedDocumentTimeoutRef.current = setTimeout(() => {
        setCopiedDocument(false)
      }, 1600)
    })
  }

  return (
    <header className="flex flex-col items-center border-border border-b px-5 pt-5 pb-4 text-center">
      <h1 className="max-w-full font-semibold text-[20px] text-card-foreground leading-snug tracking-tight">
        {client.full_name?.trim() || t("identify.unidentified")}
      </h1>
      <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
        {documentId ? (
          <button
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-muted/60 px-3 py-1 font-medium text-[13px] text-card-foreground transition-colors hover:bg-muted"
            onClick={handleCopyDocument}
            title={t("identity.copyDocument")}
            type="button"
          >
            <span className="tabular-nums">
              {[documentType, documentId].filter(Boolean).join(" ")}
            </span>
            {copiedDocument ? (
              <span className="inline-flex items-center gap-0.5 font-semibold text-[11px] text-primary">
                <CheckIcon
                  aria-hidden="true"
                  className="size-3.5 stroke-[2.4]"
                />
                {t("copied")}
              </span>
            ) : (
              <CopyIcon
                aria-hidden="true"
                className="size-3.5 text-muted-foreground"
                strokeWidth={1.8}
              />
            )}
            <span className="sr-only" role="status">
              {copiedDocument ? t("documentCopied") : ""}
            </span>
          </button>
        ) : null}
        {client.city?.trim() ? (
          <span className="inline-flex items-center rounded-full border border-border bg-muted/60 px-3 py-1 font-medium text-[13px] text-card-foreground">
            {client.city}
          </span>
        ) : null}
      </div>
      {client.gaiia_id ? (
        <div className="mt-2 flex justify-center">
          <span className="inline-flex items-center rounded-full border border-border bg-muted/60 px-3 py-1 font-medium text-[13px] text-card-foreground">
            {t("identity.gaiiaId", { id: String(client.gaiia_id) })}
          </span>
        </div>
      ) : null}
      {lastSession ? (
        <div className="mt-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/60 px-3.5 py-1 text-[12.5px]">
            <span className="text-muted-foreground">
              {t("lastSessionLabel")}
            </span>
            <span className="font-medium text-card-foreground tabular-nums">
              {lastSession}
            </span>
          </span>
        </div>
      ) : null}
    </header>
  )
}

type LookupFeedback = {
  field: "document" | "gaiia"
  /** Nombre del cliente que se mantiene cuando falla un cambio de cliente. */
  currentClientName: string | null
}

type IdentificationFormProps = {
  countryCode?: string | null
  documentCountrySelection: DocumentCountrySelection
  description: string
  documentType: DocumentType | ""
  documentNumber: string
  gaiiaId: string
  validationError: boolean
  lookupFeedback: LookupFeedback | null
  lookupError: boolean
  loading: boolean
  onDocumentTypeChange: (value: DocumentType | "") => void
  onDocumentCountrySelectionChange: (value: DocumentCountrySelection) => void
  onDocumentNumberChange: (value: string) => void
  onGaiiaIdChange: (value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}

/**
 * Formulario de consulta compartido por "Identificar cliente" y
 * "Consultar otro cliente". El error de "no encontrado" se ancla al campo que
 * se usó (documento o Gaiia ID), no a una tarjeta genérica.
 */
const IdentificationForm = ({
  countryCode,
  documentCountrySelection,
  description,
  documentType,
  documentNumber,
  gaiiaId,
  validationError,
  lookupFeedback,
  lookupError,
  loading,
  onDocumentTypeChange,
  onDocumentCountrySelectionChange,
  onDocumentNumberChange,
  onGaiiaIdChange,
  onSubmit,
}: IdentificationFormProps) => {
  const t = useTranslations("sysbrazoPanel")
  const validationErrorId = useId()
  const documentErrorId = useId()
  const gaiiaErrorId = useId()
  const gaiiaHintId = useId()

  const documentError =
    lookupFeedback?.field === "document" ? t("identify.notFoundDocument") : null
  const gaiiaError =
    lookupFeedback?.field === "gaiia" ? t("identify.notFoundDescription") : null
  let documentDescribedBy: string | undefined
  if (documentError) {
    documentDescribedBy = documentErrorId
  } else if (validationError) {
    documentDescribedBy = validationErrorId
  }
  const keepCurrentMessage = lookupFeedback?.currentClientName
    ? t("identify.notFoundCurrent", {
        name: lookupFeedback.currentClientName,
      })
    : null

  return (
    <form className="space-y-3" onSubmit={onSubmit}>
      <p className="text-[12.5px] text-muted-foreground leading-relaxed">
        {description}
      </p>
      {validationError ? (
        <p
          className="text-destructive text-xs"
          id={validationErrorId}
          role="alert"
        >
          {t("identify.validationError")}
        </p>
      ) : null}
      <label className="block space-y-1">
        <span className="font-semibold text-[11.5px] text-card-foreground">
          {t("identify.documentCountry")}
        </span>
        <span className="relative block">
          <select
            className="h-9 w-full appearance-none rounded-lg border border-border bg-card px-3 pe-8 text-[12.5px] text-card-foreground outline-none transition-colors focus:border-primary"
            disabled={loading}
            name="documentCountry"
            onChange={(event) =>
              onDocumentCountrySelectionChange(
                event.target.value as DocumentCountrySelection,
              )
            }
            value={documentCountrySelection}
          >
            <option value="auto">{t("identify.documentCountries.auto")}</option>
            <option value="CO">
              {t("identify.documentCountries.colombia")}
            </option>
            <option value="AR">
              {t("identify.documentCountries.argentina")}
            </option>
          </select>
          <ChevronDownIcon
            aria-hidden="true"
            className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
        </span>
      </label>
      <label className="block space-y-1">
        <span className="font-semibold text-[11.5px] text-card-foreground">
          {t("identify.documentType")}
        </span>
        <span className="relative block">
          <select
            aria-describedby={validationError ? validationErrorId : undefined}
            aria-invalid={validationError}
            className="h-9 w-full appearance-none rounded-lg border border-border bg-card px-3 pe-8 text-[12.5px] text-card-foreground outline-none transition-colors focus:border-primary"
            disabled={loading}
            onChange={(event) =>
              onDocumentTypeChange(event.target.value as DocumentType | "")
            }
            value={documentType}
          >
            <option value="">{t("identify.selectDocumentType")}</option>
            {countryCode === "AR" ? (
              <>
                <option value="argentinaDni">
                  {t("identify.documentTypes.argentinaDni")}
                </option>
                <option value="argentinaCuit">
                  {t("identify.documentTypes.argentinaCuit")}
                </option>
                <option value="argentinaCuil">
                  {t("identify.documentTypes.argentinaCuil")}
                </option>
              </>
            ) : (
              <>
                <option value="nationalId">
                  {t("identify.documentTypes.nationalId")}
                </option>
                <option value="foreignId">
                  {t("identify.documentTypes.foreignId")}
                </option>
                <option value="taxId">
                  {t("identify.documentTypes.taxId")}
                </option>
              </>
            )}
            <option value="passport">
              {t("identify.documentTypes.passport")}
            </option>
          </select>
          <ChevronDownIcon
            aria-hidden="true"
            className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
        </span>
      </label>
      <label className="block space-y-1">
        <span className="font-semibold text-[11.5px] text-card-foreground">
          {t("identify.documentNumber")}
        </span>
        <input
          aria-describedby={documentDescribedBy}
          aria-invalid={Boolean(documentError) || validationError}
          autoComplete="off"
          className={`h-9 w-full rounded-lg border bg-card px-3 text-[12.5px] text-card-foreground outline-none transition-colors placeholder:text-muted-foreground ${
            documentError
              ? "border-destructive focus:border-destructive"
              : "border-border focus:border-primary"
          }`}
          disabled={loading}
          onChange={(event) => onDocumentNumberChange(event.target.value)}
          placeholder={
            countryCode === "AR"
              ? t("identify.documentNumberPlaceholderArgentina")
              : t("identify.documentNumberPlaceholder")
          }
          value={documentNumber}
        />
        {documentError ? (
          <p
            className="text-[11.5px] text-destructive leading-snug"
            id={documentErrorId}
            role="alert"
          >
            {documentError}
            {keepCurrentMessage ? ` ${keepCurrentMessage}` : null}
          </p>
        ) : null}
      </label>
      <label className="block space-y-1">
        <span className="font-semibold text-[11.5px] text-card-foreground">
          {t("identify.gaiiaId")}
        </span>
        <input
          aria-describedby={gaiiaError ? gaiiaErrorId : gaiiaHintId}
          aria-invalid={Boolean(gaiiaError)}
          autoComplete="off"
          className={`h-9 w-full rounded-lg border bg-card px-3 text-[12.5px] text-card-foreground outline-none transition-colors placeholder:text-muted-foreground ${
            gaiiaError
              ? "border-destructive focus:border-destructive"
              : "border-border focus:border-primary"
          }`}
          disabled={loading}
          inputMode="numeric"
          onChange={(event) => onGaiiaIdChange(event.target.value)}
          placeholder={t("identify.gaiiaIdPlaceholder")}
          value={gaiiaId}
        />
        {gaiiaError ? (
          <p
            className="text-[11.5px] text-destructive leading-snug"
            id={gaiiaErrorId}
            role="alert"
          >
            {gaiiaError}
            {keepCurrentMessage ? ` ${keepCurrentMessage}` : null}
          </p>
        ) : (
          <span
            className="block text-[11px] text-muted-foreground"
            id={gaiiaHintId}
          >
            {t("identify.gaiiaIdHint")}
          </span>
        )}
      </label>
      <button
        className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 font-medium text-[12.5px] text-primary-foreground transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-60"
        disabled={loading}
        type="submit"
      >
        {loading ? (
          <Loader2Icon aria-hidden="true" className="size-4 animate-spin" />
        ) : (
          <SearchIcon aria-hidden="true" className="size-4" />
        )}
        {loading ? t("identify.lookingUp") : t("identify.lookup")}
      </button>
      {lookupError ? (
        <p className="text-destructive text-xs" role="alert">
          {t("identify.lookupError")}
        </p>
      ) : null}
    </form>
  )
}

/**
 * Panel de Sysbrazo (identidad + contacto + servicios + estado ONU) del inbox.
 *
 * Punto de inflexión: si el contacto no tiene `document_id`, no consulta
 * Sysbrazo y muestra "no registra como cliente". Con `document_id`, hace el
 * lookup on-demand vía `getSysbrazoClientAuthenticatedAPI`.
 *
 * Estética: una sola columna continua (mockup CRM Fibrazo) con barra de
 * identidad arriba y secciones colapsables separadas por divisores, sin cards
 * flotantes por bloque.
 */
type SysbrazoPanelProps = {
  workspaceId: string
  contactId: string
  conversationId: string
  countryCode?: string | null
  contactName?: string | null
  contextRefreshSignal?: unknown
  lastInteractionAt?: Date | string | null
}

export const SysbrazoPanel = (props: SysbrazoPanelProps) => (
  <SysbrazoPanelContent
    key={JSON.stringify([
      props.workspaceId,
      props.contactId,
      props.conversationId,
    ])}
    {...props}
  />
)

const SysbrazoPanelContent = ({
  workspaceId,
  contactId,
  conversationId,
  countryCode,
  contextRefreshSignal,
  lastInteractionAt,
}: SysbrazoPanelProps) => {
  const lastInteractionAtMs =
    normalizeInteractionDate(lastInteractionAt)?.getTime() ?? null
  const t = useTranslations("sysbrazoPanel")
  const [data, setData] = useState<SysbrazoConversationLookupResponse | null>(
    null,
  )
  const [onu, setOnu] = useState<SysbrazoOnuStatus | null | undefined>(
    undefined,
  )
  const [loading, setLoading] = useState(false)
  const [refreshingOnu, setRefreshingOnu] = useState(false)
  const [error, setError] = useState(false)
  const [documentType, setDocumentType] = useState<DocumentType | "">("")
  const [documentCountrySelection, setDocumentCountrySelection] =
    useState<DocumentCountrySelection>("auto")
  const [documentNumber, setDocumentNumber] = useState("")
  const [gaiiaId, setGaiiaId] = useState("")
  const [identificationOpen, setIdentificationOpen] = useState(true)
  const [otherClientOpen, setOtherClientOpen] = useState(false)
  const [lookupFeedback, setLookupFeedback] = useState<LookupFeedback | null>(
    null,
  )
  const [manualLookupLoading, setManualLookupLoading] = useState(false)
  const [manualLookupError, setManualLookupError] = useState(false)
  const [identificationError, setIdentificationError] = useState(false)
  const documentCountryCode =
    documentCountrySelection === "auto" ? countryCode : documentCountrySelection

  const handleDocumentCountrySelectionChange = (
    value: DocumentCountrySelection,
  ) => {
    setDocumentCountrySelection(value)
    setDocumentType("")
    setLookupFeedback(null)
    setManualLookupError(false)
    setIdentificationError(false)
  }

  // Guard contra resoluciones fuera de orden: al cambiar de contacto/
  // documento, la última petición emitida gana (una respuesta vieja y lenta
  // no debe pisar los datos del cliente que se está viendo ahora).
  const requestSeqRef = useRef(0)
  const onuSeqRef = useRef(0)
  const manualLookupSeqRef = useRef(0)
  const previousLastInteractionAtRef = useRef(lastInteractionAtMs)

  const loadOnu = useCallback(
    async (force: boolean, expectedIdentityVersion: string) => {
      const seq = ++onuSeqRef.current

      try {
        const onu = await client.contactsAPIs.getSysbrazoOnuAuthenticatedAPI({
          workspaceId,
          contactId,
          conversationId,
          expectedIdentityVersion,
          forceOnu: force,
        })
        if (onuSeqRef.current === seq) {
          setOnu(onu)
        }
      } catch {
        if (onuSeqRef.current === seq) {
          setOnu(null)
        }
      }
    },
    [workspaceId, contactId, conversationId],
  )

  const load = useCallback(async () => {
    const seq = ++requestSeqRef.current
    manualLookupSeqRef.current += 1
    onuSeqRef.current += 1
    setRefreshingOnu(false)
    setLookupFeedback(null)
    setManualLookupLoading(false)
    setOnu(undefined)
    setData(null)
    setLoading(true)
    setError(false)

    try {
      const result =
        await client.contactsAPIs.getSysbrazoClientAuthenticatedAPI({
          workspaceId,
          contactId,
          conversationId,
        })
      if (requestSeqRef.current === seq) {
        if (result.contextStatus === "active") {
          manualLookupSeqRef.current += 1
          setLookupFeedback(null)
          setManualLookupLoading(false)
        }
        setData(result)
        // La ONU se consulta aparte y asíncrona (endpoint Krill dedicado)
        // para no bloquear la card principal con el snapshot del equipo.
        if (
          result.contextStatus === "active" &&
          typeof result.identityVersion === "string" &&
          result.lookup.found &&
          result.lookup.client.has_cpe !== false
        ) {
          loadOnu(false, result.identityVersion).catch(() => undefined)
        } else {
          setOnu(null)
        }
      }
    } catch {
      if (requestSeqRef.current === seq) {
        setError(true)
      }
    } finally {
      if (requestSeqRef.current === seq) {
        setLoading(false)
      }
    }
  }, [workspaceId, contactId, conversationId, loadOnu])

  // Reenvío de validación de contacto (#15716): llama al endpoint de
  // Sysbrazo y refresca el snapshot del cliente para que las píldoras
  // reflejen el estado nuevo.
  const handleResendContactValidation = useCallback(
    async (field: SysbrazoContactValidationField) => {
      if (
        data?.contextStatus !== "active" ||
        typeof data.identityVersion !== "string"
      ) {
        return false
      }
      const seq = requestSeqRef.current
      try {
        const result =
          await client.contactsAPIs.resendSysbrazoContactValidationAuthenticatedAPI(
            {
              workspaceId,
              contactId,
              conversationId,
              expectedIdentityVersion: data.identityVersion,
              field,
            },
          )
        if (requestSeqRef.current !== seq || result?.status !== "sent") {
          return false
        }
        await load()
        return true
      } catch {
        return false
      }
    },
    [workspaceId, contactId, conversationId, data, load],
  )

  useEffect(() => {
    // Al cambiar de contacto/documento, descartar los datos del cliente
    // anterior de inmediato: nunca mostrar información stale mientras la
    // consulta del nuevo cliente está en vuelo. También invalida cualquier
    // respuesta de ONU pendiente del contacto anterior.
    onuSeqRef.current += 1
    manualLookupSeqRef.current += 1
    setOnu(undefined)
    setData(null)
    setError(false)
    setDocumentType("")
    setDocumentNumber("")
    setGaiiaId("")
    setLookupFeedback(null)
    setOtherClientOpen(false)
    setManualLookupLoading(false)
    setManualLookupError(false)
    setIdentificationError(false)
    load().catch(() => {
      // `load` ya maneja el error internamente seteando `error`; este catch
      // solo evita una promesa rechazada sin manejador.
    })
    return () => {
      requestSeqRef.current += 1
      onuSeqRef.current += 1
      manualLookupSeqRef.current += 1
    }
  }, [load])

  useEffect(() => {
    if (contextRefreshSignal !== undefined) {
      load().catch(() => undefined)
    }
  }, [contextRefreshSignal, load])

  useEffect(() => {
    if (previousLastInteractionAtRef.current === lastInteractionAtMs) {
      return
    }
    previousLastInteractionAtRef.current = lastInteractionAtMs
    load().catch(() => undefined)
  }, [lastInteractionAtMs, load])

  useEffect(() => {
    if (data?.contextStatus !== "active") {
      return
    }
    const version = data.identityVersion
    const remaining = Math.max(0, data.expiresAt.getTime() - Date.now())
    const timeout = setTimeout(() => {
      onuSeqRef.current += 1
      manualLookupSeqRef.current += 1
      setOnu(null)
      setLookupFeedback(null)
      setOtherClientOpen(false)
      setData((current) =>
        current?.contextStatus === "active" &&
        current.identityVersion === version
          ? { contextStatus: "expired" }
          : current,
      )
    }, remaining)
    return () => clearTimeout(timeout)
  }, [data])

  const handleRefreshOnu = async () => {
    if (
      data?.contextStatus !== "active" ||
      typeof data.identityVersion !== "string" ||
      !data.lookup.found ||
      data.lookup.client.has_cpe === false
    ) {
      return
    }
    setRefreshingOnu(true)
    const seq = requestSeqRef.current
    try {
      await loadOnu(true, data.identityVersion)
    } finally {
      if (requestSeqRef.current === seq) {
        setRefreshingOnu(false)
      }
    }
  }

  const contextLookup =
    data?.contextStatus === "active" && data.lookup.found ? data.lookup : null
  const sysbrazoClient = contextLookup?.client ?? null
  const canShowConversationData = Boolean(
    data?.contextStatus === "active" &&
      typeof data.identityVersion === "string" &&
      data.lookup.found &&
      sysbrazoClient &&
      String(data.lookup.client.id) === String(sysbrazoClient.id),
  )

  const handleManualLookup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const documentId = documentNumber.trim()
    const hasDocument = Boolean(documentType && documentId)
    setLookupFeedback(null)
    setManualLookupError(false)
    if (
      Boolean(documentType) !== Boolean(documentId) ||
      !(hasDocument || gaiiaId)
    ) {
      setIdentificationError(true)
      return
    }
    setIdentificationError(false)

    // En "Consultar otro cliente" se conserva la ficha actual si el lookup no
    // encuentra al cliente nuevo. El endpoint ya no borra la identidad antes
    // de consultar, así que este mensaje solo informa el resultado.
    const keptClientName = sysbrazoClient
      ? sysbrazoClient.full_name?.trim() || t("identify.unidentified")
      : null
    const seq = ++manualLookupSeqRef.current
    setManualLookupLoading(true)
    try {
      const result =
        await client.contactsAPIs.confirmSysbrazoClientByDocumentAuthenticatedAPI(
          {
            workspaceId,
            contactId,
            conversationId,
            ...(documentType && documentId ? { documentType, documentId } : {}),
            ...(gaiiaId ? { gaiiaId } : {}),
          },
        )
      if (manualLookupSeqRef.current !== seq) {
        return
      }
      if (result.found) {
        setDocumentType("")
        setDocumentNumber("")
        setGaiiaId("")
        setOtherClientOpen(false)
        await load()
      } else {
        setLookupFeedback({
          field: hasDocument ? "document" : "gaiia",
          currentClientName: keptClientName,
        })
      }
    } catch {
      if (manualLookupSeqRef.current === seq) {
        setManualLookupError(true)
      }
    } finally {
      if (manualLookupSeqRef.current === seq) {
        setManualLookupLoading(false)
      }
    }
  }

  return (
    <div className="sysbrazo-panel overflow-hidden border-border border-b bg-background">
      {sysbrazoClient ? (
        <>
          <PanelSection
            contentClassName="space-y-3"
            onOpenChange={(open) => {
              setOtherClientOpen(open)
              if (open) {
                setLookupFeedback(null)
                setManualLookupError(false)
                setIdentificationError(false)
              }
            }}
            open={otherClientOpen}
            title={t("identify.other.title")}
          >
            <IdentificationForm
              countryCode={documentCountryCode}
              description={t("identify.other.description")}
              documentCountrySelection={documentCountrySelection}
              documentNumber={documentNumber}
              documentType={documentType}
              gaiiaId={gaiiaId}
              loading={manualLookupLoading || loading}
              lookupError={manualLookupError}
              lookupFeedback={lookupFeedback}
              onDocumentCountrySelectionChange={
                handleDocumentCountrySelectionChange
              }
              onDocumentNumberChange={(value) => {
                setDocumentNumber(value)
                setLookupFeedback(null)
                setManualLookupError(false)
                setIdentificationError(false)
              }}
              onDocumentTypeChange={(value) => {
                setDocumentType(value)
                setLookupFeedback(null)
                setManualLookupError(false)
                setIdentificationError(false)
              }}
              onGaiiaIdChange={(value) => {
                setGaiiaId(value.replace(/\D/g, ""))
                setLookupFeedback(null)
                setManualLookupError(false)
                setIdentificationError(false)
              }}
              onSubmit={handleManualLookup}
              validationError={identificationError}
            />
          </PanelSection>
          <SysbrazoClientHeader
            client={sysbrazoClient}
            lastInteractionAt={lastInteractionAt}
          />
          <ContactBlock
            allowResend={canShowConversationData}
            client={sysbrazoClient}
            key={
              data?.contextStatus === "active" ? data.identityVersion : "manual"
            }
            onResend={handleResendContactValidation}
          />
          <ServicesBlock
            baseUrl={contextLookup?.baseUrl}
            client={sysbrazoClient}
          />
          {canShowConversationData && data?.contextStatus === "active" ? (
            <>
              {/* #15466/#15923: autodiagnóstico, ONU y tickets cargan aparte y
                  asíncronos; Estado ONU va entre Autodiagnóstico y Tickets. */}
              <AutodiagnosticBlock
                contactId={contactId}
                conversationId={conversationId}
                expectedIdentityVersion={data.identityVersion}
                hasCpe={sysbrazoClient.has_cpe !== false}
                key={data.identityVersion}
                workspaceId={workspaceId}
              />
              <OnuBlock
                onRefresh={handleRefreshOnu}
                onu={onu}
                refreshing={refreshingOnu}
              />
              <TicketsBlock
                contactId={contactId}
                conversationId={conversationId}
                expectedIdentityVersion={data.identityVersion}
                key={data.identityVersion}
                workspaceId={workspaceId}
              />
              <NotesBlock
                contactId={contactId}
                conversationId={conversationId}
                expectedIdentityVersion={data.identityVersion}
                key={data.identityVersion}
                workspaceId={workspaceId}
              />
              <MultimediaBlock
                contactId={contactId}
                conversationId={conversationId}
                expectedIdentityVersion={data.identityVersion}
                key={data.identityVersion}
                workspaceId={workspaceId}
              />
            </>
          ) : null}
        </>
      ) : (
        <>
          {loading ? null : (
            <header className="border-border border-b px-5 py-4 text-center">
              <h1 className="font-semibold text-[20px] text-card-foreground leading-snug tracking-tight">
                {t("identify.unidentified")}
              </h1>
            </header>
          )}
          <PanelSection
            contentClassName="space-y-3"
            onOpenChange={setIdentificationOpen}
            open={identificationOpen}
            title={t("identify.title")}
          >
            <IdentificationForm
              countryCode={documentCountryCode}
              description={t("identify.description")}
              documentCountrySelection={documentCountrySelection}
              documentNumber={documentNumber}
              documentType={documentType}
              gaiiaId={gaiiaId}
              loading={manualLookupLoading || loading}
              lookupError={manualLookupError}
              lookupFeedback={lookupFeedback}
              onDocumentCountrySelectionChange={
                handleDocumentCountrySelectionChange
              }
              onDocumentNumberChange={(value) => {
                setDocumentNumber(value)
                setLookupFeedback(null)
                setManualLookupError(false)
                setIdentificationError(false)
              }}
              onDocumentTypeChange={(value) => {
                setDocumentType(value)
                setLookupFeedback(null)
                setManualLookupError(false)
                setIdentificationError(false)
              }}
              onGaiiaIdChange={(value) => {
                setGaiiaId(value.replace(/\D/g, ""))
                setLookupFeedback(null)
                setManualLookupError(false)
                setIdentificationError(false)
              }}
              onSubmit={handleManualLookup}
              validationError={identificationError}
            />
          </PanelSection>
          {loading && !data ? (
            <div className="flex items-center justify-center gap-2 px-4 py-5 text-muted-foreground text-xs">
              <Loader2Icon aria-hidden="true" className="size-4 animate-spin" />
              {t("loading")}
            </div>
          ) : null}
          {error && !data ? (
            <p className="px-4 py-4 text-destructive text-xs" role="alert">
              {t("error")}
            </p>
          ) : null}
          {data?.contextStatus === "expired" ? <InactiveContextCard /> : null}
          {data?.contextStatus === "active" && !data.lookup.found ? (
            <NotRegisteredCard />
          ) : null}
        </>
      )}
    </div>
  )
}
