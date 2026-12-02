import { hmacSha256Hex, timingSafeStringEqual } from "@chatbotx.io/utils/crypto"

export const WHATSAPP_SIGNATURE_HEADER = "x-hub-signature-256"
const SIGNATURE_PREFIX = "sha256="

/**
 * Verifies Meta's `x-hub-signature-256` header: `sha256=` + lowercase hex
 * HMAC-SHA256 of the exact request body bytes, keyed with the Meta App Secret.
 * Hashing the raw bytes (not a decoded/re-serialised string) keeps non-ASCII
 * payloads byte-identical to what Meta signed.
 */
export const verifyWhatsappSignature = async (input: {
  rawBody: ArrayBuffer
  signatureHeader: string | null
  appSecret: string
}): Promise<boolean> => {
  const { rawBody, signatureHeader, appSecret } = input
  if (!(appSecret && signatureHeader?.startsWith(SIGNATURE_PREFIX))) {
    return false
  }

  try {
    const received = signatureHeader
      .slice(SIGNATURE_PREFIX.length)
      .toLowerCase()
    const expected = await hmacSha256Hex(appSecret, rawBody)
    return timingSafeStringEqual(received, expected)
  } catch {
    return false
  }
}
