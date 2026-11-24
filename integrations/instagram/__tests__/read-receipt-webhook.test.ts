import { expect, test, vi } from "vitest"
import { webhookHandler } from "../src/handlers/webhook"
import { hmacSha256Hex } from "../src/lib/webhook"

test("preserves the message ID in a messaging_seen receipt", async () => {
  const secret = "webhook-secret"
  const body = JSON.stringify({
    object: "instagram",
    entry: [
      {
        id: "ig-account-id",
        time: 1_783_674_105,
        messaging: [
          {
            sender: { id: "sender-id" },
            recipient: { id: "ig-account-id" },
            timestamp: 1_783_674_105,
            read: { mid: "read-message-id" },
          },
        ],
      },
    ],
  })
  const signature = await hmacSha256Hex(secret, body)
  const add = vi.fn()

  await webhookHandler({
    config: { clientSecret: secret },
    req: new Request("https://example.test/webhook", {
      method: "POST",
      body,
      headers: { "x-hub-signature-256": `sha256=${signature}` },
    }),
    queue: { add },
  } as never)

  expect(add).toHaveBeenCalledWith(
    "contactMarkAsRead",
    expect.objectContaining({
      data: expect.objectContaining({
        integrationType: "instagram",
        sourceConversationId: "sender-id",
        payload: expect.objectContaining({
          entry: [
            expect.objectContaining({
              messaging: [
                expect.objectContaining({ read: { mid: "read-message-id" } }),
              ],
            }),
          ],
        }),
      }),
    }),
  )
})
