import { expect, test, vi } from "vitest"
import { webhookHandler } from "../src/handlers/webhook"
import { hmacSha256Hex } from "../src/lib/webhook"

const sign = async (secret: string, body: string) =>
  `sha256=${await hmacSha256Hex(secret, body)}`

test("routes message_deliveries mids to the shared status pipeline", async () => {
  const secret = "webhook-secret"
  const body = JSON.stringify({
    object: "page",
    entry: [
      {
        id: "page-1",
        time: 1_783_674_105,
        messaging: [
          {
            sender: { id: "psid-1" },
            recipient: { id: "page-1" },
            timestamp: 1_783_674_105,
            delivery: {
              mids: ["mid-1", "mid-2"],
              watermark: 1_783_674_105_000,
            },
          },
        ],
      },
    ],
  })
  const add = vi.fn()

  await webhookHandler({
    config: { clientSecret: secret },
    req: new Request("https://example.test/webhook", {
      method: "POST",
      body,
      headers: { "x-hub-signature-256": await sign(secret, body) },
    }),
    queue: { add },
  } as never)

  const deliveryJobs = add.mock.calls.filter(
    ([name]) => name === "messageStatus",
  )
  expect(deliveryJobs.map(([, job]) => job.data.payload.messageId)).toEqual([
    "mid-1",
    "mid-2",
  ])
  expect(deliveryJobs[0]?.[1].data).toEqual(
    expect.objectContaining({
      integrationType: "messenger",
      integrationIdentifier: "page-1",
      payload: expect.objectContaining({
        status: "delivered",
        customerId: "psid-1",
      }),
    }),
  )
})
