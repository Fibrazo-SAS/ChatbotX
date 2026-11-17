import { createHmac, timingSafeEqual } from "node:crypto"
import {
  IntegrationJobAction,
  integrationQueue,
} from "@chatbotx.io/worker-config"
import { z } from "zod"
import { logger } from "@/lib/log"

export const dynamic = "force-dynamic"

const INCIDENT_BATCH = 500

const bodySchema = z.object({
  event_id: z.string().trim().min(1).max(128),
  event_name: z.enum([
    "client.incident.detected",
    "client.incident.resolved",
    "client.tickets.changed",
  ]),
  data: z.object({
    affected: z.boolean(),
    source: z.string().trim().min(1).max(64),
    client_ids: z
      .array(z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]))
      .min(1)
      .max(INCIDENT_BATCH * 20),
  }),
})

const json = (status: number, body: unknown) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  })

/**
 * Accepts either the shared bearer token or an HMAC signature. The signature is
 * `t=<unix>,v1=<hex hmac of "t.body">` and only valid within the freshness
 * window, so a captured delivery cannot be replayed later.
 */
const isAuthorized = ({
  authorization,
  body,
  signature,
}: {
  authorization: string | null
  body: string
  signature: string | null
}): boolean => {
  if (isValidSignature(signature, body)) {
    return true
  }

  const secret = process.env.SYSBRAZO_INCIDENT_WEBHOOK_TOKEN
  if (!(secret && authorization)) {
    return false
  }

  const [scheme, token] = authorization.split(" ", 2)
  if (scheme !== "Bearer" || !token) {
    return false
  }

  const provided = Buffer.from(token)
  const expected = Buffer.from(secret)

  return (
    provided.length === expected.length && timingSafeEqual(provided, expected)
  )
}

const SIGNATURE_TOLERANCE_SECONDS = 300

const isValidSignature = (header: string | null, body: string): boolean => {
  const secret = process.env.SYSBRAZO_INCIDENT_WEBHOOK_SECRET
  if (!(secret && header)) {
    return false
  }

  const parts = new Map(
    header.split(",").map((part) => {
      const [key, ...value] = part.trim().split("=")
      return [key, value.join("=")] as const
    }),
  )
  const timestamp = parts.get("t")
  const providedSignature = parts.get("v1")
  if (!(timestamp && providedSignature)) {
    return false
  }

  const timestampSeconds = Number(timestamp)
  if (!Number.isFinite(timestampSeconds)) {
    return false
  }
  if (
    Math.abs(Date.now() / 1000 - timestampSeconds) > SIGNATURE_TOLERANCE_SECONDS
  ) {
    return false
  }

  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${body}`)
    .digest()
  let provided: Buffer
  try {
    provided = Buffer.from(providedSignature, "hex")
  } catch {
    return false
  }

  return (
    provided.length === expected.length && timingSafeEqual(provided, expected)
  )
}

/**
 * Server-to-server receiver for Sysbrazo client incident changes.
 *
 * The body only says which Sysbrazo clients changed; the worker re-reads the
 * authoritative ticket state per affected conversation, so resolving one
 * incident cannot clear a customer that another incident still affects.
 */
export async function POST(request: Request) {
  // Read once: the HMAC is computed over the exact bytes Sysbrazo signed.
  let rawBody: string
  try {
    rawBody = await request.text()
  } catch {
    return json(400, { ok: false, error: "invalid body" })
  }

  if (
    !isAuthorized({
      authorization: request.headers.get("authorization"),
      signature: request.headers.get("x-sysbrazo-signature"),
      body: rawBody,
    })
  ) {
    return json(401, { ok: false, error: "unauthorized" })
  }

  let body: z.infer<typeof bodySchema>
  try {
    body = bodySchema.parse(JSON.parse(rawBody))
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "sysbrazo incidents: schema error",
    )
    return json(400, { ok: false, error: "schema" })
  }

  const clientIds = [...new Set(body.data.client_ids.map((id) => String(id)))]

  const batches: string[][] = []
  for (let index = 0; index < clientIds.length; index += INCIDENT_BATCH) {
    batches.push(clientIds.slice(index, index + INCIDENT_BATCH))
  }

  await Promise.all(
    batches.map((batch, index) =>
      integrationQueue.add(
        IntegrationJobAction.sysbrazoIncidentRefresh,
        {
          type: IntegrationJobAction.sysbrazoIncidentRefresh,
          data: {
            affected: body.data.affected,
            source: body.data.source,
            sysbrazoClientIds: batch,
          },
        },
        {
          // Replays of the same Sysbrazo event collapse onto the same jobs
          // while they are still in the queue.
          jobId: `sysbrazo-incident-${body.event_id}-${index}`,
          removeOnComplete: { age: 3600, count: 10_000 },
          removeOnFail: { age: 86_400 },
        },
      ),
    ),
  )

  return json(202, {
    ok: true,
    event: body.event_name,
    clients: clientIds.length,
    jobs: batches.length,
  })
}
