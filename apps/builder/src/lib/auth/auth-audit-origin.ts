import { isIP } from "node:net"
import type { AuthAuditEvent } from "@chatbotx.io/auth/server"
import { authAuditService } from "@chatbotx.io/business"
import { ROOT_TENANT_ID } from "@chatbotx.io/database/schema"
import { logger } from "@/lib/log"

type Country = "co" | "ar" | "unknown"
type Origin = { country: Country; ipAddress?: string; userAgent?: string }

/**
 * The builder currently has no verified Cloudflare-to-Caddy trust boundary.
 * No forwarded/Cloudflare header is evidence of a client's location until
 * ingress is checked for origin bypass and header spoofing. The verified mode
 * exists for that later deployment; callers MUST NOT enable it based on DNS,
 * the presence of headers, x-domain, or any value supplied by the requester.
 */
export function resolveAuthAuditOrigin(
  request: Request | undefined,
  ingress: "unverified" | "verified-cloudflare" = "unverified",
): Origin {
  const headers = request?.headers
  const userAgent = headers?.get("user-agent") ?? undefined
  if (ingress !== "verified-cloudflare") {
    return { country: "unknown", userAgent }
  }

  const candidateIp = headers?.get("cf-connecting-ip")?.trim()
  const ipAddress = candidateIp && isIP(candidateIp) ? candidateIp : undefined
  const countryCode = headers?.get("cf-ipcountry")?.toUpperCase()
  // Never attach a country to an absent or invalid connecting IP.
  let country: Country = "unknown"
  if (ipAddress && countryCode === "CO") {
    country = "co"
  } else if (ipAddress && countryCode === "AR") {
    country = "ar"
  }
  return { country, ipAddress, userAgent }
}

const handledRequests = new WeakSet<Request>()

export function wasAuthAuditHandled(request: Request): boolean {
  return handledRequests.has(request)
}

export async function recordAuthAuditEvent(
  event: AuthAuditEvent,
  request?: Request,
): Promise<void> {
  if (event.tenantId !== ROOT_TENANT_ID) {
    return
  }
  if (request) {
    handledRequests.add(request)
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      authAuditService.record({
        ...event,
        ...resolveAuthAuditOrigin(request),
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("auth audit timeout")), 1500)
      }),
    ])
  } catch {
    // The business service logs insert failures; guard against an unexpected
    // exception as well, without leaking the request body or a credential.
    logger.warn({ event: event.event }, "Auth audit insert failed")
  } finally {
    if (timer) {
      clearTimeout(timer)
    }
  }
}

/** Fallback for pre-dispatch validation/rate-limit failures that skip hooks.after. */
export async function recordAuthAuditFallback(
  request: Request,
  tenantId: string,
  response?: Response,
): Promise<void> {
  if (tenantId !== ROOT_TENANT_ID || wasAuthAuditHandled(request)) {
    return
  }

  const path = new URL(request.url).pathname.split("/api/auth")[1] ?? ""
  const isRejectedRedirect = (() => {
    const location = response?.headers.get("location")
    if (
      !(location && response) ||
      response.status < 300 ||
      response.status >= 400
    ) {
      return false
    }
    try {
      return new URL(location, request.url).searchParams.has("error")
    } catch {
      return false
    }
  })()
  if (response && response.status < 400 && !isRejectedRedirect) {
    return
  }

  const event: AuthAuditEvent = {
    tenantId,
    event: "sign_in_rejected",
    result: "rejected",
    reason: "authentication_rejected",
  }
  if (path === "/sign-in/email") {
    event.method = "email"
    try {
      const body = await request.clone().json()
      if (typeof body?.email === "string") {
        event.attemptedIdentifier = body.email
      }
    } catch {
      // Invalid JSON is itself a rejected attempt; never inspect passwords.
    }
  } else if (path === "/callback/google") {
    event.method = "google"
  } else if (path === "/magic-link/verify") {
    event.event = "email_magic_link_used"
    event.reason = "invalid_or_expired_link"
  } else if (
    path === "/sign-in/magic-link" ||
    path === "/request-password-reset"
  ) {
    event.event =
      path === "/sign-in/magic-link"
        ? "email_magic_link_requested"
        : "password_reset_requested"
    if (path === "/request-password-reset") {
      event.channel = "email"
    }
    try {
      const body = await request.clone().json()
      if (typeof body?.email === "string") {
        event.attemptedIdentifier = body.email
      }
    } catch {
      // No raw request data in audit logs.
    }
  } else {
    return
  }
  await recordAuthAuditEvent(event, request)
}
