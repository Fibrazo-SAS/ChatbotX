import { Buffer } from "node:buffer"
import { hmacSha256Hex, timingSafeStringEqual } from "@chatbotx.io/utils/crypto"
import { createGuestConversationId } from "./guest-conversation-id"

// A receipt capability is deliberately separate from the short-lived guest
// access token. Expiry and BETTER_AUTH_SECRET rotation revoke it; there is no
// per-session revocation or renewal without a separate server-side registry.
const TTL_SECONDS = 180 * 24 * 60 * 60
const PREFIX = "webchat-receipt-v1:"
const SCOPES = ["message:delivered", "message:read"] as const

type ReceiptCapability = {
  exp: number
  guestConversationId: string
  scopes: typeof SCOPES
  webchatId: string
  workspaceId: string
}

const signature = (payload: string) => {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret) {
    throw new Error("BETTER_AUTH_SECRET is required")
  }
  return hmacSha256Hex(secret, PREFIX + payload)
}

// There is intentionally no mint API accepting a caller-supplied guest id.
export async function createReceiptGuestSession(
  workspaceId: string,
  webchatId: string,
) {
  const guestConversationId = createGuestConversationId(workspaceId)
  const payload: ReceiptCapability = {
    exp: Math.floor(Date.now() / 1000) + TTL_SECONDS,
    guestConversationId,
    scopes: SCOPES,
    webchatId,
    workspaceId,
  }
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url")
  return {
    guestConversationId,
    receiptCapability: `${encoded}.${await signature(encoded)}`,
  }
}

export async function verifyReceiptCapability(input: {
  guestConversationId: string
  scope: (typeof SCOPES)[number]
  token: string | null | undefined
  webchatId: string
  workspaceId: string
}): Promise<boolean> {
  if (!input.token || input.token.length > 4096) {
    return false
  }
  const segments = input.token.split(".")
  if (segments.length !== 2 || !segments[0] || !segments[1]) {
    return false
  }
  const [encoded, receivedSignature] = segments
  if (!timingSafeStringEqual(receivedSignature, await signature(encoded))) {
    return false
  }
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    )
    if (!payload || typeof payload !== "object") {
      return false
    }
    const claims = payload as Partial<ReceiptCapability>
    return (
      claims.workspaceId === input.workspaceId &&
      claims.webchatId === input.webchatId &&
      claims.guestConversationId === input.guestConversationId &&
      Array.isArray(claims.scopes) &&
      claims.scopes.includes(input.scope) &&
      typeof claims.exp === "number" &&
      Number.isSafeInteger(claims.exp) &&
      claims.exp > Math.floor(Date.now() / 1000)
    )
  } catch {
    return false
  }
}
