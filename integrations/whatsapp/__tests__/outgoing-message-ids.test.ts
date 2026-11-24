import { beforeEach, describe, expect, test, vi } from "vitest"

const { mockSendMessage, mockGetWhatsappClient } = vi.hoisted(() => {
  const sendMessageFn = vi.fn()
  return {
    mockSendMessage: sendMessageFn,
    mockGetWhatsappClient: vi.fn(() => ({ sendMessage: sendMessageFn })),
  }
})

vi.mock("../src/client", () => ({
  getWhatsappClient: mockGetWhatsappClient,
}))

vi.mock("../src/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

const { sendMessage } = await import("../src/handlers/message/outgoing-message")

const ctx = {
  auth: { metadata: { phoneNumber: { id: "pn-1" } } },
  integrationDetail: { registrationStatus: "registered" },
} as never
const contact = { id: "contact-1", sourceId: "84123456789" } as never

describe("whatsapp sendMessage returns provider message ids", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSendMessage.mockResolvedValue({
      messaging_product: "whatsapp",
      messages: [{ id: "wamid.provider-1" }],
    })
  })

  test("returns the provider message id so the worker can persist sourceId", async () => {
    const reportPart = vi.fn().mockResolvedValue(undefined)
    const result = await sendMessage({
      ctx,
      data: {
        contact,
        message: { id: "msg-1", contentType: "text", text: "hello" },
        deliveryTracking: {
          callbackDataForPart: (partId: string) =>
            `cx1:msg-1:1700000000000:attempt-1:${partId}`,
          reportPart,
        },
      },
    } as never)

    expect(mockSendMessage).toHaveBeenCalledTimes(1)
    expect(mockSendMessage).toHaveBeenCalledWith(
      "pn-1",
      contact.sourceId,
      expect.objectContaining({ body: "hello" }),
      undefined,
      "cx1:msg-1:1700000000000:attempt-1:part-1",
    )
    expect(result).toEqual({ messageIds: ["wamid.provider-1"] })
  })

  test("does not block provider sends on local registration status", async () => {
    await sendMessage({
      ctx: {
        auth: { metadata: { phoneNumber: { id: "pn-1" } } },
        integrationDetail: { registrationStatus: "pending_verification" },
      },
      data: {
        contact,
        message: { id: "msg-2", contentType: "text", text: "hello" },
      },
    } as never)

    expect(mockSendMessage).toHaveBeenCalledWith(
      "pn-1",
      contact.sourceId,
      expect.objectContaining({
        body: "hello",
      }),
    )
  })

  test("reports stable part progress and keeps accepted parts on a retry", async () => {
    const reportPart = vi.fn().mockResolvedValue(undefined)
    mockSendMessage
      .mockResolvedValueOnce({
        messaging_product: "whatsapp",
        messages: [{ id: "wamid.text" }],
      })
      .mockResolvedValueOnce({
        messaging_product: "whatsapp",
        messages: [{ id: "wamid.image" }],
      })

    const result = await sendMessage({
      ctx,
      data: {
        contact,
        message: {
          id: "msg-3",
          contentType: "text",
          text: "hello",
          attachments: [
            {
              fileType: "image",
              mimeType: "image/jpeg",
              originPath: "uploads/image.jpg",
              size: 1,
              url: "https://example.test/image.jpg",
            },
          ],
        },
        deliveryTracking: { reportPart },
      },
    } as never)

    expect(reportPart).toHaveBeenNthCalledWith(1, {
      id: "part-1",
      status: "sending",
    })
    expect(reportPart).toHaveBeenNthCalledWith(2, {
      id: "part-1",
      status: "accepted",
      providerMessageId: "wamid.text",
    })
    expect(reportPart).toHaveBeenNthCalledWith(3, {
      id: "part-2",
      status: "sending",
    })
    expect(reportPart).toHaveBeenNthCalledWith(4, {
      id: "part-2",
      status: "accepted",
      providerMessageId: "wamid.image",
    })
    expect(result.messageIds).toEqual(["wamid.text", "wamid.image"])

    mockSendMessage.mockClear()
    mockSendMessage.mockResolvedValueOnce({
      messaging_product: "whatsapp",
      messages: [{ id: "wamid.image-retry" }],
    })

    const retryResult = await sendMessage({
      ctx,
      data: {
        contact,
        message: {
          id: "msg-3",
          contentType: "text",
          text: "hello",
          attachments: [
            {
              fileType: "image",
              mimeType: "image/jpeg",
              originPath: "uploads/image.jpg",
              size: 1,
              url: "https://example.test/image.jpg",
            },
          ],
          contentAttributes: {
            delivery: {
              parts: [
                {
                  id: "part-1",
                  status: "accepted",
                  providerMessageId: "wamid.text",
                },
                { id: "part-2", status: "failed" },
              ],
            },
          },
        },
      },
    } as never)

    expect(mockSendMessage).toHaveBeenCalledTimes(1)
    expect(retryResult.messageIds).toEqual(["wamid.text", "wamid.image-retry"])
  })
})
