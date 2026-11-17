import { timingSafeEqual } from "node:crypto"
import { workspaceMemberService } from "@chatbotx.io/business"
import { z } from "zod"
import { env } from "@/env"
import { logger } from "@/lib/log"

export const dynamic = "force-dynamic"

const bodySchema = z.object({
  userId: z.string().trim().min(1).max(64),
  workspaceId: z.string().trim().min(1).max(64),
})

const json = (status: number, body: unknown) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  })

const isAuthorized = (authorization: string | null): boolean => {
  const expected = env.REALTIME_BROADCAST_SECRET
  if (!(expected && authorization)) {
    return false
  }

  const [scheme, token] = authorization.split(" ", 2)
  if (scheme !== "Bearer" || !token) {
    return false
  }

  const provided = Buffer.from(token)
  const expectedBuffer = Buffer.from(expected)

  return (
    provided.length === expectedBuffer.length &&
    timingSafeEqual(provided, expectedBuffer)
  )
}

/**
 * Server-to-server check used by `apps/realtime` before it accepts a socket
 * into a workspace room. Realtime is a PartyKit edge service with no database
 * access, so membership must be resolved here. Not cached: a revoked member
 * must not keep receiving workspace events on reconnect.
 */
export async function POST(request: Request) {
  if (!isAuthorized(request.headers.get("authorization"))) {
    return json(401, { ok: false, error: "unauthorized" })
  }

  let body: z.infer<typeof bodySchema>
  try {
    body = bodySchema.parse(await request.json())
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "realtime authorize: schema error",
    )
    return json(400, { ok: false, error: "schema" })
  }

  try {
    const member = await workspaceMemberService.findMembership({
      userId: body.userId,
      workspaceId: body.workspaceId,
    })

    return json(200, {
      allowed: Boolean(member && !member.workspace.scheduledDeletionAt),
    })
  } catch (error) {
    logger.error(
      { err: error, workspaceId: body.workspaceId },
      "realtime authorize: membership lookup failed",
    )
    return json(503, { ok: false, error: "unavailable" })
  }
}
