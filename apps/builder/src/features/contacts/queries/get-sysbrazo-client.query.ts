import {
  botFieldService,
  externalRequestService,
  flowVersionService,
  sysbrazoClientMultimediaService,
} from "@chatbotx.io/business"
import { z } from "zod"
import {
  type SysbrazoConversationLookupResponse,
  type SysbrazoLookupResponse,
  type SysbrazoOnuStatus,
  sysbrazoClientListResponseSchema,
  sysbrazoClientSchema,
  sysbrazoOnuStatusSchema,
} from "../schema/sysbrazo-client"
import {
  normalizeDocumentId,
  SYSBRAZO_BOT_PATH,
  SYSBRAZO_DOCUMENT_FIELD_NAME,
  SYSBRAZO_ONU_PATH,
} from "../sysbrazo-config"
import { listContactCustomFields } from "./list-contact-fields.query"

/**
 * Variable global FIJA del workspace con la URL (o plantilla) de Sysbrazo
 * para traer los datos del cliente. El nombre es fijo y es la convención;
 * el VALOR cambia por entorno (dev/prod/ngrok local) y puede referenciar
 * otras variables globales (`{{LOCAL_URL}}`) y `{{document_id}}`, que el
 * panel resuelve encadenado. Si el workspace no la define, se cae al nodo
 * `callApi` del flujo publicado.
 */
const SYSBRAZO_BASE_URL_VARIABLE = "SYSBRAZO_CLIENT_API_URL"
const DOCUMENT_ID_TOKEN_NAME = "document_id"
const TRAILING_SLASHES_RE = /\/+$/
const VARIABLE_TOKEN_RE = /\{\{(\w+)\}\}/g
const MAX_RESOLUTION_PASSES = 5

const extractTokenNames = (text: string): string[] => {
  const names = new Set<string>()
  for (const match of text.matchAll(VARIABLE_TOKEN_RE)) {
    if (match[1]) {
      names.add(match[1])
    }
  }
  return [...names]
}

const interpolate = (text: string, mapping: Record<string, string>): string =>
  text.replace(VARIABLE_TOKEN_RE, (token, name: string) =>
    mapping[name] === undefined ? token : mapping[name],
  )

/**
 * Resolución encadenada de `{{...}}`: `document_id` → el documento del
 * contacto; cualquier otro token → variable global del workspace por nombre.
 * Itera hasta estabilizar (soporta variables dentro de variables, p.ej.
 * `SYSBRAZO_CLIENT_API_URL = {{LOCAL_URL}}/api/...`) con tope de pasadas
 * contra ciclos.
 */
const resolveNestedVariables = async (
  workspaceId: string,
  template: string,
  documentId: string,
): Promise<string> => {
  let current = template

  for (let pass = 0; pass < MAX_RESOLUTION_PASSES; pass++) {
    const tokens = extractTokenNames(current)
    if (tokens.length === 0) {
      break
    }

    const mapping: Record<string, string> = {}
    for (const name of tokens) {
      if (name === DOCUMENT_ID_TOKEN_NAME) {
        mapping[name] = documentId
        continue
      }
      const field = await botFieldService.findByKey({ workspaceId, key: name })
      if (typeof field?.value === "string" && field.value.trim() !== "") {
        mapping[name] = field.value.trim()
      }
    }

    const next = interpolate(current, mapping)
    if (next === current) {
      break
    }
    current = next
  }

  return current
}

const RESIDUAL_TOKEN_RE = /\{\{\w+\}\}/

/** URL del lookup ya resuelta y completa (path incluido), o error claro. */
const buildLookupUrl = (resolved: string, documentId: string): string => {
  let url = resolved.trim()

  // Sin el path del endpoint → era una URL base: completarla.
  if (!url.includes(SYSBRAZO_BOT_PATH)) {
    url = `${url.replace(TRAILING_SLASHES_RE, "")}${SYSBRAZO_BOT_PATH}?document_id=${documentId}&botmaker=1`
  }

  if (RESIDUAL_TOKEN_RE.test(url)) {
    throw new Error(
      `The Sysbrazo URL template has unresolved variables: ${url}`,
    )
  }

  return url
}

type CallApiConfig = {
  url: string
  headers: Array<{ key: string; value: string }>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value)

const extractHeaders = (raw: unknown): CallApiConfig["headers"] =>
  Array.isArray(raw)
    ? raw
        .filter(
          (header): header is { key: string; value: string } =>
            Boolean(header) &&
            typeof header === "object" &&
            typeof (header as { key?: unknown }).key === "string" &&
            typeof (header as { value?: unknown }).value === "string",
        )
        .map((header) => ({ key: header.key.trim(), value: header.value }))
    : []

/**
 * Recorre el JSON de un nodo buscando el sub-paso `callApi` de Sysbrazo. En el
 * flujo real el paso no es un nodo del lienzo: vive anidado como objeto con
 * `stepType: "callApi"` dentro de `data.details.steps` (u otros contenedores)
 * de un nodo tipo `sendMessage`/`performAction`. La búsqueda recursiva cubre
 * cualquier anidado sin depender de una forma concreta.
 */
const collectSysbrazoCallApiSteps = (
  value: unknown,
  acc: CallApiConfig[],
): void => {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectSysbrazoCallApiSteps(item, acc)
    }
    return
  }

  if (!isRecord(value)) {
    return
  }

  if (
    value.stepType === "callApi" &&
    typeof value.url === "string" &&
    value.url.includes(SYSBRAZO_BOT_PATH)
  ) {
    acc.push({ url: value.url, headers: extractHeaders(value.headers) })
  }

  for (const child of Object.values(value)) {
    collectSysbrazoCallApiSteps(child, acc)
  }
}

/**
 * El paso `callApi` del flujo como fuente única de la config del lookup.
 *
 * Busca en las versiones publicadas de los flujos del workspace el sub-paso
 * `callApi` cuya URL apunte al endpoint de Sysbrazo del bot
 * (`/api/botmaker/client/by-document`) y devuelve su URL + cabeceras tal cual
 * están configuradas (incluida la Authorization). Si cambian el paso, el panel
 * lo sigue sin tocar código ni `.env`.
 */
const findSysbrazoCallApiConfig = async (
  workspaceId: string,
): Promise<CallApiConfig | null> => {
  const versions =
    await flowVersionService.listLatestPublishedByWorkspace(workspaceId)

  for (const version of versions) {
    const nodes = Array.isArray(version.nodes) ? version.nodes : []

    for (const node of nodes) {
      const matches: CallApiConfig[] = []
      collectSysbrazoCallApiSteps(node, matches)
      const match = matches.find((candidate) => candidate.url !== "")
      if (match) {
        return match
      }
    }
  }

  return null
}

/**
 * Resuelve la URL + cabeceras del lookup: la URL sale de la variable global
 * FIJA `SYSBRAZO_CLIENT_API_URL` (plantilla con tokens anidados); si el
 * workspace no la define, cae a la URL del nodo `callApi` del flujo. Las
 * cabeceras (Authorization) siempre salen del nodo — es la fuente única de
 * credenciales.
 */
export const resolveSysbrazoRequest = async (
  workspaceId: string,
  documentId: string,
): Promise<{
  url: string
  headers: Array<{ key: string; value: string }>
}> => {
  const config = await findSysbrazoCallApiConfig(workspaceId)
  if (!config) {
    throw new Error(
      "Sysbrazo callApi step not found in the workspace published flows",
    )
  }

  const field = await botFieldService.findByKey({
    workspaceId,
    key: SYSBRAZO_BASE_URL_VARIABLE,
  })
  const template =
    typeof field?.value === "string" && field.value.trim() !== ""
      ? field.value.trim()
      : config.url

  const url = buildLookupUrl(
    await resolveNestedVariables(workspaceId, template, documentId),
    documentId,
  )
  const headers = await Promise.all(
    config.headers.map(async (header) => ({
      key: header.key,
      value: await resolveNestedVariables(
        workspaceId,
        header.value,
        documentId,
      ),
    })),
  )

  return { url, headers }
}

/**
 * Documento del contacto normalizado para Sysbrazo (`document_id` custom
 * field validado con la misma regla del upstream), o `null` si no hay
 * documento o no cumple la regla. Helper compartido: lo usa el lookup
 * principal y las consultas de soporte (autodiagnósticos/tickets), que
 * necesitan el mismo documento para resolver credenciales sin repetir la
 * lectura del custom field.
 */
export const resolveContactSysbrazoDocumentId = async ({
  workspaceId,
  contactId,
}: {
  workspaceId: string
  contactId: string
}): Promise<string | null> => {
  const { data: fields } = await listContactCustomFields({
    workspaceId,
    contactId,
  })

  const documentField = fields.find(
    (field) => field.name === SYSBRAZO_DOCUMENT_FIELD_NAME,
  )
  const rawDocumentId = documentField?.value?.trim() ?? ""

  if (rawDocumentId === "") {
    return null
  }

  return normalizeDocumentId(rawDocumentId)
}

/**
 * Lookup on-demand del panel contra Sysbrazo, gatillado por el custom field
 * `document_id` del contacto (el "punto de inflexión"). Sin documento → no
 * consulta. `404` → `{ found: false }` (no registra como cliente).
 *
 * El `document_id` es input no confiable (viene del canal): se normaliza y
 * valida antes de consultar, replicando la regla de Sysbrazo.
 */
export const getSysbrazoClientByDocument = async ({
  workspaceId,
  contactId,
}: {
  workspaceId: string
  contactId: string
}): Promise<SysbrazoLookupResponse> => {
  const documentId = await resolveContactSysbrazoDocumentId({
    workspaceId,
    contactId,
  })

  if (documentId === null) {
    return { found: false }
  }

  return await getSysbrazoClientByDocumentId({ workspaceId, documentId })
}

export const getSysbrazoClientByDocumentId = async ({
  workspaceId,
  documentId,
}: {
  workspaceId: string
  documentId: string
}): Promise<SysbrazoLookupResponse> => {
  const { url, headers } = await resolveSysbrazoRequest(workspaceId, documentId)

  const result = await externalRequestService.execute(
    {
      method: "GET",
      url,
      headers,
    },
    { workspaceId },
  )

  if (result.statusCode === 404) {
    return { found: false }
  }

  if (result.statusCode >= 400) {
    throw new Error(`Sysbrazo lookup failed with status ${result.statusCode}`)
  }

  const parsed = sysbrazoClientListResponseSchema.parse(
    JSON.parse(result.responseBody),
  )
  const client = parsed.data[0]

  if (!client) {
    return { found: false }
  }

  return { found: true, client, baseUrl: new URL(url).origin }
}

const identifiedClientResponseSchema = z.object({
  data: z.array(
    sysbrazoClientSchema.extend({
      identity_document_id: z.union([z.string(), z.number()]).nullable(),
      primary_client_id: z.union([z.string(), z.number()]).nullable(),
    }),
  ),
})

type IdentifiedClientLookup =
  | { found: false }
  | {
      found: true
      lookup: Extract<SysbrazoLookupResponse, { found: true }>
      identityDocumentId: string | null
      primaryClientId: string | null
    }

export const getSysbrazoClientByGaiiaId = async ({
  workspaceId,
  documentId,
  gaiiaId,
}: {
  workspaceId: string
  documentId?: string
  gaiiaId: string
}): Promise<IdentifiedClientLookup> => {
  const { url: configuredUrl, headers } = await resolveSysbrazoRequest(
    workspaceId,
    documentId ?? "0",
  )
  const url = new URL(configuredUrl)
  if (!url.pathname.endsWith(SYSBRAZO_BOT_PATH)) {
    throw new Error("Invalid Sysbrazo lookup path")
  }
  url.pathname = `${url.pathname.slice(0, -"by-document".length)}by-gaiia`
  url.searchParams.delete("document_id")
  // Consultar la identidad no debe asignar un flujo ni generar un enlace mágico.
  url.searchParams.delete("skip")
  url.searchParams.delete("phone_number")
  url.searchParams.set("gaiia_id", gaiiaId)
  const result = await externalRequestService.execute(
    { method: "GET", url: url.toString(), headers },
    { workspaceId },
  )
  if (result.statusCode === 404) {
    return { found: false }
  }
  if (result.statusCode >= 400) {
    throw new Error(`Sysbrazo lookup failed with status ${result.statusCode}`)
  }
  const client = identifiedClientResponseSchema.parse(
    JSON.parse(result.responseBody),
  ).data[0]
  if (!client) {
    return { found: false }
  }
  const { identity_document_id, primary_client_id, ...profile } = client
  return {
    found: true,
    lookup: { found: true, client: profile, baseUrl: url.origin },
    identityDocumentId:
      identity_document_id === null
        ? null
        : normalizeDocumentId(String(identity_document_id)),
    primaryClientId:
      primary_client_id === null ? null : String(primary_client_id),
  }
}

const documentInstallationsSchema = z.object({
  data: z.array(
    z.object({
      id: z.union([z.string(), z.number()]),
      installations: z
        .array(
          z.object({
            id: z.union([z.string(), z.number()]),
            gaiia_id: z.union([z.string(), z.number()]).nullable().optional(),
          }),
        )
        .nullable()
        .optional(),
    }),
  ),
})

const getInstallationGaiiaId = async (input: {
  workspaceId: string
  documentId: string
  primaryClientId: string
  clientId: string
}): Promise<string | null> => {
  const { url: configuredUrl, headers } = await resolveSysbrazoRequest(
    input.workspaceId,
    input.documentId,
  )
  const url = new URL(configuredUrl)
  url.searchParams.set("with_installations", "1")
  url.searchParams.delete("skip")
  url.searchParams.delete("phone_number")
  const result = await externalRequestService.execute(
    { method: "GET", url: url.toString(), headers },
    { workspaceId: input.workspaceId },
  )
  if (result.statusCode === 404) {
    return null
  }
  if (result.statusCode >= 400) {
    throw new Error(`Sysbrazo lookup failed with status ${result.statusCode}`)
  }
  const primary = documentInstallationsSchema.parse(
    JSON.parse(result.responseBody),
  ).data[0]
  if (!primary || String(primary.id) !== input.primaryClientId) {
    return null
  }
  const installation = primary.installations?.find(
    (item) => String(item.id) === input.clientId,
  )
  return installation?.gaiia_id == null ? null : String(installation.gaiia_id)
}

export const getSysbrazoClientForConversation = async ({
  workspaceId,
  conversationId,
}: {
  workspaceId: string
  conversationId: string
}): Promise<SysbrazoConversationLookupResponse> => {
  const context = await sysbrazoClientMultimediaService.findActiveContext({
    workspaceId,
    conversationId,
  })
  if (context) {
    const lookup = await getSysbrazoClientByDocumentId({
      workspaceId,
      documentId: context.documentId,
    })
    let resolvedLookup = lookup
    if (lookup.found && String(lookup.client.id) !== context.sysbrazoClientId) {
      // La lista del titular permite recuperar la instalación sin pedir otro ID.
      const gaiiaId = await getInstallationGaiiaId({
        workspaceId,
        documentId: context.documentId,
        primaryClientId: String(lookup.client.id),
        clientId: context.sysbrazoClientId,
      })
      const installation = gaiiaId
        ? await getSysbrazoClientByGaiiaId({
            workspaceId,
            documentId: context.documentId,
            gaiiaId,
          })
        : { found: false as const }
      resolvedLookup =
        installation.found &&
        installation.identityDocumentId === context.documentId &&
        installation.primaryClientId === String(lookup.client.id) &&
        String(installation.lookup.client.gaiia_id ?? "") === gaiiaId &&
        String(installation.lookup.client.id) === context.sysbrazoClientId
          ? installation.lookup
          : { found: false }
    }
    const currentContext =
      await sysbrazoClientMultimediaService.findActiveContext({
        workspaceId,
        conversationId,
      })
    if (
      currentContext?.id !== context.id ||
      currentContext.identityVersion !== context.identityVersion ||
      currentContext.documentId !== context.documentId ||
      currentContext.sysbrazoClientId !== context.sysbrazoClientId
    ) {
      const contextStatus =
        await sysbrazoClientMultimediaService.getContextState({
          workspaceId,
          conversationId,
        })
      return {
        // A replacement raced the upstream request. Do not expose the old
        // client while the panel waits for the context-change realtime refresh.
        contextStatus: contextStatus === "active" ? "missing" : contextStatus,
      }
    }
    return {
      contextStatus: "active",
      expiresAt: currentContext.expiresAt,
      identityVersion: currentContext.identityVersion,
      // A document can be reassigned upstream. The panel remains bound to the
      // client resolved at confirmation time; it never silently switches to a
      // different client without a new confirmed document flow.
      lookup:
        resolvedLookup.found &&
        String(resolvedLookup.client.id) !== context.sysbrazoClientId
          ? { found: false }
          : resolvedLookup,
    }
  }
  const contextStatus = await sysbrazoClientMultimediaService.getContextState({
    workspaceId,
    conversationId,
  })
  return {
    contextStatus: contextStatus === "active" ? "missing" : contextStatus,
  }
}

/**
 * Snapshot ONU/CPE dedicado, consultado aparte del lookup principal (el
 * endpoint que consume el propio `CpeTechnicalStatus` de Sysbrazo:
 * `/api/krill/cpe-onu-status/{clientId}`). `force` salta la cache de 1 h
 * (botón "Refrescar" del panel). `404` (sin CPE provisionada) → `null`.
 *
 * La URL base y las cabeceras salen de la misma config del nodo `callApi`
 * del flujo (fuente única), igual que el lookup principal.
 */
export const getSysbrazoClientOnu = async ({
  workspaceId,
  clientId,
  force = false,
}: {
  workspaceId: string
  clientId: string
  force?: boolean
}): Promise<SysbrazoOnuStatus | null> => {
  const { url: lookupUrl, headers } = await resolveSysbrazoRequest(
    workspaceId,
    "0",
  )
  const origin = new URL(lookupUrl).origin
  const url =
    `${origin}${SYSBRAZO_ONU_PATH}/${encodeURIComponent(clientId)}` +
    (force ? "?force=1" : "")

  const result = await externalRequestService.execute(
    {
      method: "GET",
      url,
      headers,
    },
    { workspaceId },
  )

  // 404 = sin CPE provisionada; 500 = Krill no disponible/falló (p.ej.
  // ambiente local sin Krill configurado). Ambos se normalizan a null para
  // que el panel muestre "Sin información" en vez de romper.
  if (result.statusCode === 404 || result.statusCode === 500) {
    return null
  }

  if (result.statusCode >= 400) {
    throw new Error(
      `Sysbrazo ONU status failed with status ${result.statusCode}`,
    )
  }

  return sysbrazoOnuStatusSchema.parse(JSON.parse(result.responseBody))
}
