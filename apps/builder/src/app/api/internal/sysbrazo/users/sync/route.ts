import { createHash, timingSafeEqual } from "node:crypto"
import { isIP } from "node:net"
import { requestPasswordSetup } from "@chatbotx.io/auth/password-setup"
import { authAuditService, userService } from "@chatbotx.io/business"
import {
  authAuditCountries,
  ROOT_TENANT_ID,
} from "@chatbotx.io/database/partials"
import { z } from "zod"
import { env } from "@/env"
import { logger } from "@/lib/log"

export const dynamic = "force-dynamic"

const userSchema = z
  .object({
    name: z.string().trim().min(1).max(255).optional(),
    email: z.email().max(255),
    username: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9._-]{3,64}$/, "invalid username")
      .max(64)
      .nullish(),
    phone: z
      .string()
      .trim()
      .regex(/^\+[1-9]\d{6,14}$/, "invalid phone")
      .nullish(),
  })
  .strict()

// These fields describe the original administrator request in Sysbrazo, not
// the server-to-server call received by this route. Legacy callers omit them.
const actorSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    email: z.email().max(255),
    occurredAt: z.iso.datetime({ offset: true }).optional(),
    ipAddress: z
      .string()
      .refine((value) => isIP(value) !== 0, "invalid IP address")
      .optional(),
    country: authAuditCountries.optional(),
    userAgent: z.string().max(2048).optional(),
  })
  .strict()

const bodySchema = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("upsert"),
    user: userSchema.extend({
      name: z.string().trim().min(1).max(255),
    }),
  }),
  z.object({
    operation: z.literal("deactivate"),
    user: userSchema,
    actor: actorSchema.optional(),
  }),
  z.object({ operation: z.literal("reactivate"), user: userSchema }),
])

const json = (status: number, body: unknown) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  })

const isAuthorized = (authorization: string | null): boolean => {
  const secret = process.env.SYSBRAZO_SYNC_TOKEN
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

const emailHash = (email: string) =>
  createHash("sha256").update(email).digest("hex")

/**
 * Internal server-to-server contract for the paired Sysbrazo deployment
 * (ticket 15418). Deliberately NOT part of the public workspace-token API:
 * it provisions platform users, authenticated only by a shared secret.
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
      "sysbrazo users sync: schema error",
    )
    return json(400, { ok: false, error: "schema" })
  }

  const email = body.user.email.trim().toLowerCase()
  const emailHashValue = emailHash(email)

  try {
    if (body.operation === "upsert") {
      const { user, result } = await userService.upsertSyncedUser({
        email,
        name: body.user.name,
        username: body.user.username ?? null,
        phone: body.user.phone ?? null,
      })

      if (result === "updated") {
        logger.info(
          { operation: "upsert", result, emailHash: emailHashValue },
          "sysbrazo users sync",
        )
        return json(200, { ok: true, result })
      }

      // New account: send the single-use 24h set-password invitation (ticket
      // 15137). Mirror of the /admin/users invite flow, but triggered by
      // Sysbrazo instead of a platform super admin.
      const headerEntries: [string, string][] = []
      request.headers.forEach((value, key) => {
        headerEntries.push([key, value])
      })
      const syntheticRequest = new Request(env.NEXT_PUBLIC_BUILDER_URL, {
        headers: headerEntries,
      })

      try {
        await requestPasswordSetup({
          email: user.email,
          request: syntheticRequest,
        })
      } catch (error) {
        // Roll back the unverifiable row: a retry will trip the duplicate
        // email gate otherwise.
        await userService.deleteUnverifiedPlatformUser(user.id)
        logger.warn(
          {
            emailHash: emailHashValue,
            err: error instanceof Error ? error.message : String(error),
          },
          "sysbrazo users sync: invite failed",
        )
        return json(500, { ok: false, error: "invite_failed" })
      }

      logger.info(
        {
          operation: "upsert",
          result: "created",
          emailHash: emailHashValue,
        },
        "sysbrazo users sync",
      )
      return json(200, { ok: true, result: "created" })
    }

    if (body.operation === "deactivate") {
      const target = await userService.findByEmail(email)
      const result = await userService.deactivateSyncedUser(email)

      if (result === "user_not_found") {
        return json(404, { ok: false, error: "user_not_found" })
      }
      if (result === "protected_user") {
        return json(409, {
          ok: false,
          error: "protected_user",
          message: "The platform super admin cannot be deactivated",
        })
      }

      if (result === "deactivated" && target?.tenantId === ROOT_TENANT_ID) {
        await authAuditService.record({
          tenantId: ROOT_TENANT_ID,
          event: "user_deactivated",
          result: "success",
          country: body.actor?.ipAddress
            ? (body.actor.country ?? "unknown")
            : "unknown",
          createdAt: body.actor?.occurredAt
            ? new Date(body.actor.occurredAt)
            : undefined,
          targetUserId: target.id,
          targetUserName: target.name,
          targetUserEmail: target.email,
          actorUserName: body.actor?.name,
          actorUserEmail: body.actor?.email,
          ipAddress: body.actor?.ipAddress,
          userAgent: body.actor?.userAgent,
        })
      }

      logger.info(
        { operation: "deactivate", result, emailHash: emailHashValue },
        "sysbrazo users sync",
      )
      return json(200, { ok: true, result })
    }

    // reactivate
    const result = await userService.reactivateSyncedUser(email)

    if (result === "user_not_found") {
      return json(404, { ok: false, error: "user_not_found" })
    }

    logger.info(
      { operation: "reactivate", result, emailHash: emailHashValue },
      "sysbrazo users sync",
    )
    return json(200, { ok: true, result })
  } catch (error) {
    logger.error(
      {
        operation: body.operation,
        emailHash: emailHashValue,
        err: error instanceof Error ? error.message : String(error),
      },
      "sysbrazo users sync failed",
    )
    return json(500, { ok: false, error: "internal" })
  }
}
