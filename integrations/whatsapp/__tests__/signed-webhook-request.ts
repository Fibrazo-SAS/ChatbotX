import { createHmac } from "node:crypto"

/**
 * Shared test fixture: a POST signed the way Meta signs webhooks
 * (`x-hub-signature-256: sha256=<hex HMAC-SHA256 of the raw body>`).
 * Signs with node:crypto on purpose, so tests cross-check the handler's
 * Web Crypto implementation against an independent one.
 */
export const TEST_APP_SECRET = "test-app-secret"

export const metaSignature = (body: string, secret = TEST_APP_SECRET) =>
  `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`

export const signedWebhookRequest = (
  body: string,
  secret = TEST_APP_SECRET,
): Request =>
  new Request("https://example.com/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-hub-signature-256": metaSignature(body, secret),
    },
    body,
  })
