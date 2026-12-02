import { createHash } from "node:crypto"
import type { ContextQueue, HandleRequestProps } from "@chatbotx.io/sdk"
import { describe, expect, test, vi } from "vitest"
import { webhookHandler } from "../src/handlers/webhook"
import type { ZaloConfig } from "../src/schema/definition"

const APP_ID = "app-1"
const OA_SECRET_KEY = "oa-secret-key"

const messageEvent = JSON.stringify({
  app_id: APP_ID,
  event_name: "user_send_text",
  timestamp: "1765440000000",
  sender: { id: "user-1" },
  recipient: { id: "oa-1" },
  message: { msg_id: "m-1", text: "hola" },
})

const tagEvent = JSON.stringify({
  app_id: APP_ID,
  event_name: "add_user_to_tag",
  oa_id: "oa-1",
  timestamp: "1765440000000",
})

// Zalo's documented MAC: sha256(appId + raw body + timestamp + OA Secret Key),
// computed with node:crypto to cross-check the handler's Web Crypto path.
const zaloMac = (body: string, key = OA_SECRET_KEY) => {
  const { timestamp } = JSON.parse(body) as { timestamp: string }
  return `mac=${createHash("sha256")
    .update(`${APP_ID}${body}${timestamp}${key}`)
    .digest("hex")}`
}

const run = (input: {
  body: string
  signature?: string
  config?: Partial<ZaloConfig>
  queueAdd: ContextQueue["add"]
}) =>
  webhookHandler({
    config: { clientId: APP_ID, ...input.config },
    req: new Request("https://example.com/webhook", {
      method: "POST",
      body: input.body,
      headers: {
        "Content-Type": "application/json",
        ...(input.signature ? { "X-ZEvent-Signature": input.signature } : {}),
      },
    }),
    queue: { add: input.queueAdd },
  } as unknown as HandleRequestProps<ZaloConfig>)

describe("zalo webhookHandler signature (OA Secret Key configured)", () => {
  const config = { oaSecretKey: OA_SECRET_KEY }

  test("enqueues a message signed with the OA Secret Key", async () => {
    const queueAdd = vi.fn()

    await expect(
      run({
        body: messageEvent,
        signature: zaloMac(messageEvent),
        config,
        queueAdd,
      }),
    ).resolves.toBe("ok")

    expect(queueAdd).toHaveBeenCalledWith("incomingMessage", expect.anything())
  })

  test.each([
    ["signed with another key", zaloMac(messageEvent, "attacker")],
    ["unsigned", undefined],
    ["with a malformed header", "mac="],
  ])("rejects a message %s", async (_label, signature) => {
    const queueAdd = vi.fn()

    await expect(
      run({ body: messageEvent, signature, config, queueAdd }),
    ).rejects.toThrow("Invalid webhook signature")

    expect(queueAdd).not.toHaveBeenCalled()
  })

  test("rejects a forged tag event too (it used to bypass every check)", async () => {
    const queueAdd = vi.fn()

    await expect(run({ body: tagEvent, config, queueAdd })).rejects.toThrow(
      "Invalid webhook signature",
    )

    expect(queueAdd).not.toHaveBeenCalled()
  })

  test("routes a correctly signed tag event", async () => {
    const queueAdd = vi.fn()

    await run({
      body: tagEvent,
      signature: zaloMac(tagEvent),
      config,
      queueAdd,
    })

    expect(queueAdd).toHaveBeenCalledWith(
      "channelLabelChange",
      expect.anything(),
    )
  })
})

describe("zalo webhookHandler signature (no OA Secret Key yet)", () => {
  test("accepts unsigned events so existing setups keep working", async () => {
    const queueAdd = vi.fn()

    await expect(run({ body: messageEvent, queueAdd })).resolves.toBe("ok")

    expect(queueAdd).toHaveBeenCalledWith("incomingMessage", expect.anything())
  })
})
