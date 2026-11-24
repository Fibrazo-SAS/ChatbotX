import { hmacSha256Hex } from "@chatbotx.io/utils/crypto"
import { afterEach, describe, expect, test, vi } from "vitest"
import {
  createReceiptGuestSession,
  verifyReceiptCapability,
} from "@/features/integration-webchat/lib/receipt-capability"

const GUEST_ID =
  /^12:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe("webchat receipt capabilities", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.useRealTimers()
  })

  test("binds a server-generated session to its exact workspace, webchat, guest and scope", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "test-only-secret")
    const session = await createReceiptGuestSession("12", "34")
    const input = {
      workspaceId: "12",
      webchatId: "34",
      guestConversationId: session.guestConversationId,
      token: session.receiptCapability,
      scope: "message:read" as const,
    }
    expect(session.guestConversationId).toMatch(GUEST_ID)
    expect(await verifyReceiptCapability(input)).toBe(true)
    expect(await verifyReceiptCapability({ ...input, workspaceId: "13" })).toBe(
      false,
    )
    expect(await verifyReceiptCapability({ ...input, webchatId: "35" })).toBe(
      false,
    )
    expect(
      await verifyReceiptCapability({
        ...input,
        guestConversationId: "12:someone-else",
      }),
    ).toBe(false)
    expect(
      await verifyReceiptCapability({ ...input, token: `${input.token}x` }),
    ).toBe(false)
  })

  test("expires and becomes invalid when the signing secret rotates", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"))
    vi.stubEnv("BETTER_AUTH_SECRET", "test-only-secret")
    const session = await createReceiptGuestSession("12", "34")
    const input = {
      workspaceId: "12",
      webchatId: "34",
      guestConversationId: session.guestConversationId,
      token: session.receiptCapability,
      scope: "message:delivered" as const,
    }
    vi.stubEnv("BETTER_AUTH_SECRET", "rotated-test-secret")
    expect(await verifyReceiptCapability(input)).toBe(false)
    vi.stubEnv("BETTER_AUTH_SECRET", "test-only-secret")
    vi.setSystemTime(new Date("2026-07-01T00:00:00Z"))
    expect(await verifyReceiptCapability(input)).toBe(false)
  })

  test("rejects a correctly signed capability without the requested scope", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "test-only-secret")
    const session = await createReceiptGuestSession("12", "34")
    const encoded = session.receiptCapability.split(".")[0] as string
    const claims = JSON.parse(Buffer.from(encoded, "base64url").toString())
    claims.scopes = ["message:delivered"]
    const modified = Buffer.from(JSON.stringify(claims)).toString("base64url")
    const signed = await hmacSha256Hex(
      "test-only-secret",
      `webchat-receipt-v1:${modified}`,
    )
    expect(
      await verifyReceiptCapability({
        workspaceId: "12",
        webchatId: "34",
        guestConversationId: session.guestConversationId,
        token: `${modified}.${signed}`,
        scope: "message:read",
      }),
    ).toBe(false)
  })
})
