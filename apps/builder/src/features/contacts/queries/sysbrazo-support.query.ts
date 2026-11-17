import {
  externalRequestService,
  sysbrazoClientMultimediaService,
} from "@chatbotx.io/business"
import { ChatbotXException } from "@chatbotx.io/business/errors"
import { z } from "zod"
import { getCurrentUser } from "@/lib/auth/utils"
import {
  type SysbrazoNotesResponse,
  sysbrazoNotesResponseSchema,
} from "../schema/sysbrazo-notes"
import type { SysbrazoContactValidationField } from "../schema/sysbrazo-support"
import {
  type SysbrazoAutodiagnosticsLookup,
  type SysbrazoAutodiagnosticTicketOutcome,
  type SysbrazoDiagnosticDetail,
  type SysbrazoResendContactValidationResponse,
  type SysbrazoStartDiagnosticResponse,
  type SysbrazoTicketsLookup,
  sysbrazoAutodiagnosticsResponseSchema,
  sysbrazoAutodiagnosticTicketResponseSchema,
  sysbrazoDiagnosticDetailSchema,
  sysbrazoStartDiagnosticResponseSchema,
  sysbrazoTicketsResponseSchema,
} from "../schema/sysbrazo-support"
import {
  getSysbrazoClientByDocument,
  resolveContactSysbrazoDocumentId,
  resolveSysbrazoRequest,
} from "./get-sysbrazo-client.query"

/**
 * Consultas de soporte del panel (#15466) contra los endpoints nuevos de
 * Sysbrazo. El `clientId` de Sysbrazo NUNCA lo aporta el navegador: se
 * resuelve en servidor desde el contacto (mismo lookup de #15467). Las
 * cabeceras (Authorization incluida) salen de la MISMA fuente única que el
 * lookup: el nodo `callApi` del flujo — no hay una credencial separada.
 */

const AUTODIAGNOSTICS_PATH = "/api/botmaker/client"
const CONTACT_VALIDATION_RESEND_PATH = "/contact-validation/resend"
const CREATE_AUTODIAGNOSTIC_TICKET_PATH = "/api/technical_support/create-ticket"
const DEFAULT_PAGE = 1
const DEFAULT_PER_PAGE = 3
const MAX_PER_PAGE = 100

type SupportContext = {
  clientId: string
  origin: string
  headers: Array<{ key: string; value: string }>
  conversation?: {
    workspaceId: string
    conversationId: string
    documentId: string
    contextId: string
    identityVersion: string
  }
}

/** Resuelve el contexto (clientId + URL base + cabeceras) o null sin contacto. */
const resolveSupportContext = async ({
  workspaceId,
  contactId,
  conversationId,
  expectedIdentityVersion,
}: {
  workspaceId: string
  contactId: string
  conversationId?: string
  expectedIdentityVersion?: string
}): Promise<SupportContext | null> => {
  if (conversationId) {
    const active = await sysbrazoClientMultimediaService.findActiveContext({
      workspaceId,
      conversationId,
    })
    if (
      !(active && expectedIdentityVersion) ||
      active.identityVersion !== expectedIdentityVersion
    ) {
      throw new ChatbotXException(
        "Sysbrazo conversation context changed or expired",
        "CONFLICT",
        409,
      )
    }
    const { url, headers } = await resolveSysbrazoRequest(
      workspaceId,
      active.documentId,
    )
    const context: SupportContext = {
      clientId: active.sysbrazoClientId,
      origin: new URL(url).origin,
      headers,
      conversation: {
        workspaceId,
        conversationId,
        documentId: active.documentId,
        contextId: active.id,
        identityVersion: active.identityVersion,
      },
    }
    await assertCurrentSupportContext(context)
    return context
  }
  const lookup = await getSysbrazoClientByDocument({ workspaceId, contactId })
  if (!lookup.found) {
    return null
  }

  const documentId = await resolveContactSysbrazoDocumentId({
    workspaceId,
    contactId,
  })
  if (documentId === null) {
    return null
  }

  const { url, headers } = await resolveSysbrazoRequest(workspaceId, documentId)

  return {
    clientId: String(lookup.client.id),
    origin: new URL(url).origin,
    headers,
  }
}

const assertCurrentSupportContext = async (context: SupportContext) => {
  if (!context.conversation) {
    return
  }
  const active = await sysbrazoClientMultimediaService.findActiveContext({
    workspaceId: context.conversation.workspaceId,
    conversationId: context.conversation.conversationId,
  })
  if (
    !active ||
    active.id !== context.conversation.contextId ||
    active.identityVersion !== context.conversation.identityVersion ||
    active.documentId !== context.conversation.documentId ||
    active.sysbrazoClientId !== context.clientId
  ) {
    throw new ChatbotXException(
      "Sysbrazo conversation context changed or expired",
      "CONFLICT",
      409,
    )
  }
}

const clampPerPage = (perPage: number): number =>
  Math.min(Math.max(Math.trunc(perPage) || DEFAULT_PER_PAGE, 1), MAX_PER_PAGE)

const clampPage = (page: number): number =>
  Math.max(Math.trunc(page) || DEFAULT_PAGE, 1)

/** Ejecuta y parsea JSON; los status >= 400 son error explícito del bloque. */
const executeSupportJson = async <T>({
  context,
  path,
  method = "GET",
  body,
  workspaceId,
  parse,
}: {
  context: SupportContext
  path: string
  method?: "GET" | "POST" | "PATCH"
  body?: unknown
  workspaceId: string
  parse: (raw: unknown) => T
}): Promise<T> => {
  const headers = [...context.headers]
  if (
    method === "POST" &&
    !headers.some((h) => h.key.toLowerCase() === "content-type")
  ) {
    headers.push({ key: "Content-Type", value: "application/json" })
  }

  await assertCurrentSupportContext(context)
  const result = await externalRequestService.execute(
    {
      method,
      url: `${context.origin}${path}`,
      headers,
      ...(body === undefined
        ? {}
        : { body: { bodyType: "json", jsonBody: JSON.stringify(body) } }),
    },
    { workspaceId },
  )

  if (method === "GET") {
    await assertCurrentSupportContext(context)
  }
  if (result.statusCode >= 400) {
    throw new Error(
      `Sysbrazo support request failed with status ${result.statusCode}: ${path}`,
    )
  }

  return parse(JSON.parse(result.responseBody))
}

/**
 * Últimas ejecuciones de autodiagnóstico (más reciente primero) con total
 * para el historial. Sin contacto Sysbrazo → `{ found: false }`.
 */
export const getSysbrazoAutodiagnostics = async ({
  workspaceId,
  contactId,
  conversationId,
  expectedIdentityVersion,
  page = DEFAULT_PAGE,
  perPage = DEFAULT_PER_PAGE,
}: {
  workspaceId: string
  contactId: string
  conversationId?: string
  expectedIdentityVersion?: string
  page?: number
  perPage?: number
}): Promise<SysbrazoAutodiagnosticsLookup> => {
  const context = await resolveSupportContext({
    workspaceId,
    contactId,
    conversationId,
    expectedIdentityVersion,
  })
  if (!context) {
    return { found: false }
  }

  const safePage = clampPage(page)
  const safePerPage = clampPerPage(perPage)
  const parsed = await executeSupportJson({
    context,
    workspaceId,
    path:
      `${AUTODIAGNOSTICS_PATH}/${encodeURIComponent(context.clientId)}/autodiagnostics` +
      `?page=${safePage}&per_page=${safePerPage}`,
    parse: (raw) => sysbrazoAutodiagnosticsResponseSchema.parse(raw),
  })

  return { found: true, items: parsed.items, total: parsed.total }
}

/**
 * Detalle/progreso de una ejecución. `run_id` se valida contra el cliente
 * resuelto en servidor (nunca se acepta un run de otro cliente).
 */
export const getSysbrazoAutodiagnosticDetail = async ({
  workspaceId,
  contactId,
  conversationId,
  expectedIdentityVersion,
  runId,
}: {
  workspaceId: string
  contactId: string
  conversationId?: string
  expectedIdentityVersion?: string
  runId: number
}): Promise<SysbrazoDiagnosticDetail> => {
  const context = await resolveSupportContext({
    workspaceId,
    contactId,
    conversationId,
    expectedIdentityVersion,
  })
  if (!context) {
    throw new Error("Contact not found in Sysbrazo")
  }

  return executeSupportJson({
    context,
    workspaceId,
    path:
      `${AUTODIAGNOSTICS_PATH}/${encodeURIComponent(context.clientId)}` +
      `/autodiagnostics/${encodeURIComponent(String(runId))}`,
    parse: (raw) => sysbrazoDiagnosticDetailSchema.parse(raw),
  })
}

/**
 * Delega en Sysbrazo la apertura/encolado del ticket. Los motivos habilitados
 * se filtran en el diálogo con la misma lista que usa su portal; Sysbrazo
 * conserva la validación final e idempotencia del ticket.
 */
export const createSysbrazoAutodiagnosticTicket = async ({
  workspaceId,
  contactId,
  conversationId,
  expectedIdentityVersion,
  runId,
  step,
}: {
  workspaceId: string
  contactId: string
  conversationId?: string
  expectedIdentityVersion?: string
  runId: number
  step: {
    step_name: string
    step_number: number
    status: "failed" | "error"
    details: Record<string, unknown> | null
  }
}): Promise<SysbrazoAutodiagnosticTicketOutcome> => {
  const context = await resolveSupportContext({
    workspaceId,
    contactId,
    conversationId,
    expectedIdentityVersion,
  })
  if (!context) {
    throw new Error("Contact not found in Sysbrazo")
  }

  const headers = [...context.headers]
  if (!headers.some((header) => header.key.toLowerCase() === "content-type")) {
    headers.push({ key: "Content-Type", value: "application/json" })
  }

  await assertCurrentSupportContext(context)
  const result = await externalRequestService.execute(
    {
      method: "POST",
      url: `${context.origin}${CREATE_AUTODIAGNOSTIC_TICKET_PATH}`,
      headers,
      body: {
        bodyType: "json",
        jsonBody: JSON.stringify({
          clientId: Number(context.clientId),
          step: { run_id: runId, ...step },
        }),
      },
    },
    { workspaceId },
  )
  const response = sysbrazoAutodiagnosticTicketResponseSchema.parse(
    JSON.parse(result.responseBody),
  )

  if (result.statusCode >= 400) {
    return {
      state:
        response.reason === "CLIENT_HAS_OPEN_INCIDENT" ? "blocked" : "error",
      client_message: response.client_message,
    }
  }

  return {
    state: response.queued ? "queued" : "created",
    client_message: response.client_message,
  }
}

/**
 * Inicia un autodiagnóstico desde ChatbotX (origen `chatbotx`, fijado por
 * el endpoint de Sysbrazo). Devuelve la ejecución creada o la activa
 * existente. Un 4xx del upstream (p.ej. permiso/estado) se normaliza a
 * `{ status: "error", message }` sin romper el panel.
 */
export const startSysbrazoAutodiagnostic = async ({
  workspaceId,
  contactId,
  conversationId,
  expectedIdentityVersion,
}: {
  workspaceId: string
  contactId: string
  conversationId?: string
  expectedIdentityVersion?: string
}): Promise<SysbrazoStartDiagnosticResponse> => {
  const context = await resolveSupportContext({
    workspaceId,
    contactId,
    conversationId,
    expectedIdentityVersion,
  })
  if (!context) {
    return { status: "error", message: "Contact not found in Sysbrazo" }
  }

  const headers = [...context.headers]
  if (!headers.some((h) => h.key.toLowerCase() === "content-type")) {
    headers.push({ key: "Content-Type", value: "application/json" })
  }

  // Quién lanza el run desde ChatbotX (#15466): viaja como `started_by` para
  // que Sysbrazo lo guarde en el run y el historial muestre al asesor.
  const user = await getCurrentUser()
  const startedBy =
    user == null
      ? null
      : {
          name: user.name ?? user.email,
          email: user.email,
        }

  await assertCurrentSupportContext(context)
  const result = await externalRequestService.execute(
    {
      method: "POST",
      url:
        `${context.origin}${AUTODIAGNOSTICS_PATH}` +
        `/${encodeURIComponent(context.clientId)}/autodiagnostics`,
      headers,
      body: {
        bodyType: "json",
        // El origen lo fija el backend de Sysbrazo; el asesor y el workspace
        // viajan en el contexto del canal autorizado, no como input libre.
        jsonBody: JSON.stringify({
          source: "chatbotx",
          ...(startedBy ? { started_by: startedBy } : {}),
        }),
      },
    },
    { workspaceId },
  )

  if (result.statusCode >= 400) {
    return {
      status: "error",
      message: `Sysbrazo start failed with status ${result.statusCode}`,
    }
  }

  return sysbrazoStartDiagnosticResponseSchema.parse(
    JSON.parse(result.responseBody),
  )
}

/**
 * Tickets del cliente (abiertos primero, luego más recientes). Sin contacto
 * Sysbrazo → `{ found: false }`; un proveedor caído viaja como
 * `providers[].verified === false` para mostrar "No verificado".
 */
export const getSysbrazoTickets = async ({
  workspaceId,
  contactId,
  conversationId,
  expectedIdentityVersion,
  page = DEFAULT_PAGE,
  perPage = DEFAULT_PER_PAGE,
}: {
  workspaceId: string
  contactId: string
  conversationId?: string
  expectedIdentityVersion?: string
  page?: number
  perPage?: number
}): Promise<SysbrazoTicketsLookup> => {
  const context = await resolveSupportContext({
    workspaceId,
    contactId,
    conversationId,
    expectedIdentityVersion,
  })
  if (!context) {
    return { found: false }
  }

  const safePage = clampPage(page)
  const safePerPage = clampPerPage(perPage)
  const parsed = await executeSupportJson({
    context,
    workspaceId,
    path:
      `${AUTODIAGNOSTICS_PATH}/${encodeURIComponent(context.clientId)}/tickets` +
      `?page=${safePage}&per_page=${safePerPage}`,
    parse: (raw) => sysbrazoTicketsResponseSchema.parse(raw),
  })

  return {
    found: true,
    items: parsed.items,
    total: parsed.total ?? parsed.items.length,
    page: safePage,
    perPage: safePerPage,
    providers: parsed.providers ?? undefined,
  }
}

export const getSysbrazoNotes = async ({
  workspaceId,
  contactId,
  conversationId,
  expectedIdentityVersion,
  origin,
  page = 1,
}: {
  workspaceId: string
  contactId: string
  conversationId?: string
  expectedIdentityVersion?: string
  origin?: "chat" | "sysbrazo"
  page?: number
}): Promise<SysbrazoNotesResponse | null> => {
  const context = await resolveSupportContext({
    workspaceId,
    contactId,
    conversationId,
    expectedIdentityVersion,
  })
  if (!context) {
    return null
  }

  const user = await getCurrentUser()
  if (!user) {
    throw new Error("User not found")
  }

  const query = new URLSearchParams({ page: String(clampPage(page)) })
  if (origin) {
    query.set("origin", origin)
  }

  return await executeSupportJson({
    context,
    workspaceId,
    path: `${AUTODIAGNOSTICS_PATH}/${encodeURIComponent(context.clientId)}/notes?${query}`,
    parse: (raw) => sysbrazoNotesResponseSchema.parse(raw),
  })
}

export const createSysbrazoNote = async ({
  workspaceId,
  contactId,
  conversationId,
  expectedIdentityVersion,
  notes,
}: {
  workspaceId: string
  contactId: string
  conversationId?: string
  expectedIdentityVersion?: string
  notes: string
}): Promise<SysbrazoNotesResponse["items"][number] | null> => {
  const context = await resolveSupportContext({
    workspaceId,
    contactId,
    conversationId,
    expectedIdentityVersion,
  })
  if (!context) {
    return null
  }

  const user = await getCurrentUser()
  if (!user) {
    throw new Error("User not found")
  }

  const result = await executeSupportJson({
    context,
    workspaceId,
    method: "POST",
    path: `${AUTODIAGNOSTICS_PATH}/${encodeURIComponent(context.clientId)}/notes`,
    body: {
      notes,
      actor_id: String(user.id),
      requested_by: user.name ?? user.email,
    },
    parse: (raw) =>
      z
        .object({ item: sysbrazoNotesResponseSchema.shape.items.element })
        .parse(raw),
  })

  return result.item
}

export const updateSysbrazoNote = async ({
  workspaceId,
  contactId,
  conversationId,
  expectedIdentityVersion,
  noteId,
  notes,
}: {
  workspaceId: string
  contactId: string
  conversationId?: string
  expectedIdentityVersion?: string
  noteId: string
  notes: string
}): Promise<SysbrazoNotesResponse["items"][number] | null> => {
  const context = await resolveSupportContext({
    workspaceId,
    contactId,
    conversationId,
    expectedIdentityVersion,
  })
  if (!context) {
    return null
  }

  const user = await getCurrentUser()
  if (!user) {
    throw new Error("User not found")
  }

  const result = await executeSupportJson({
    context,
    workspaceId,
    method: "PATCH",
    path: `${AUTODIAGNOSTICS_PATH}/${encodeURIComponent(context.clientId)}/notes/${encodeURIComponent(noteId)}`,
    body: {
      notes,
      actor_id: String(user.id),
    },
    parse: (raw) =>
      z
        .object({ item: sysbrazoNotesResponseSchema.shape.items.element })
        .parse(raw),
  })

  return result.item
}

/**
 * Reenvía la validación pendiente de un dato de contacto (#15716). Misma
 * semántica que las rutas web del admin de Sysbrazo: pendiente → reenvía el
 * link; sin pendiente → inicia con el valor actual. Un 4xx del upstream se
 * normaliza a `{ status: "error", message }` sin romper el panel.
 */
export const resendSysbrazoContactValidation = async ({
  workspaceId,
  contactId,
  conversationId,
  expectedIdentityVersion,
  field,
}: {
  workspaceId: string
  contactId: string
  conversationId?: string
  expectedIdentityVersion?: string
  field: SysbrazoContactValidationField
}): Promise<SysbrazoResendContactValidationResponse> => {
  const context = await resolveSupportContext({
    workspaceId,
    contactId,
    conversationId,
    expectedIdentityVersion,
  })
  if (!context) {
    return { status: "error", message: "Contact not found in Sysbrazo" }
  }

  const headers = [...context.headers]
  if (!headers.some((h) => h.key.toLowerCase() === "content-type")) {
    headers.push({ key: "Content-Type", value: "application/json" })
  }

  await assertCurrentSupportContext(context)
  const result = await externalRequestService.execute(
    {
      method: "POST",
      url:
        `${context.origin}${AUTODIAGNOSTICS_PATH}` +
        `/${encodeURIComponent(context.clientId)}${CONTACT_VALIDATION_RESEND_PATH}`,
      headers,
      body: {
        bodyType: "json",
        jsonBody: JSON.stringify({ field }),
      },
    },
    { workspaceId },
  )

  if (result.statusCode >= 400) {
    let message = `Sysbrazo resend failed with status ${result.statusCode}`
    try {
      const parsed = JSON.parse(result.responseBody) as {
        message?: string
      }
      if (parsed.message) {
        message = parsed.message
      }
    } catch {
      // keep the generic message
    }
    return { status: "error", message }
  }

  return { status: "sent" }
}
