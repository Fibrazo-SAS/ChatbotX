import { beforeEach, describe, expect, test, vi } from "vitest"

const { mockSendInstagramMessage } = vi.hoisted(() => ({
  mockSendInstagramMessage: vi.fn(),
}))

vi.mock("../src/apis/page", () => ({
  sendInstagramMessage: mockSendInstagramMessage,
}))

vi.mock("../src/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

const { sendMessage, sendFlowStep } = await import(
  "../src/handlers/message/outgoing-message"
)

const ctx = { auth: { tokens: { accessToken: "tok" } } } as never
const contact = { id: "contact-1", sourceId: "igsid-1" } as never

describe("instagram-facebook outgoing handlers return provider message ids", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSendInstagramMessage.mockResolvedValue({
      recipient_id: "igsid-1",
      message_id: "ig_provider-1",
    })
  })

  test("sendMessage returns the Send API message_id", async () => {
    const result = await sendMessage({
      ctx,
      data: {
        contact,
        message: { id: "msg-1", contentType: "text", text: "hello" },
      },
    } as never)

    expect(mockSendInstagramMessage).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ messageIds: ["ig_provider-1"] })
  })

  test("tracks accepted parts and never resends an accepted part", async () => {
    const reportPart = vi.fn().mockResolvedValue(undefined)
    await sendMessage({
      ctx,
      data: {
        contact,
        message: { id: "msg-1", contentType: "text", text: "hello" },
        deliveryTracking: { reportPart },
      },
    } as never)
    expect(reportPart.mock.calls).toEqual([
      [{ id: "part-1", status: "sending" }],
      [
        {
          id: "part-1",
          status: "accepted",
          providerMessageId: "ig_provider-1",
        },
      ],
    ])

    mockSendInstagramMessage.mockClear()
    reportPart.mockClear()
    const result = await sendMessage({
      ctx,
      data: {
        contact,
        message: {
          id: "msg-1",
          contentType: "text",
          text: "hello",
          contentAttributes: {
            delivery: {
              parts: [
                {
                  id: "part-1",
                  status: "accepted",
                  providerMessageId: "ig_provider-1",
                },
              ],
            },
          },
        },
        deliveryTracking: { reportPart },
      },
    } as never)
    expect(result.messageIds).toEqual(["ig_provider-1"])
    expect(mockSendInstagramMessage).not.toHaveBeenCalled()
    expect(reportPart).not.toHaveBeenCalled()
  })

  test("sends only the outstanding part of a multipart retry", async () => {
    const reportPart = vi.fn().mockResolvedValue(undefined)
    const result = await sendMessage({
      ctx,
      data: {
        contact,
        message: {
          contentType: "text",
          text: "hello",
          attachments: [
            { fileType: "image", url: "https://example.com/image.png" },
          ],
          contentAttributes: {
            delivery: {
              parts: [
                {
                  id: "part-1",
                  status: "accepted",
                  providerMessageId: "old-mid",
                },
                { id: "part-2", status: "not_dispatched" },
              ],
            },
          },
        },
        deliveryTracking: { reportPart },
      },
    } as never)
    expect(mockSendInstagramMessage).toHaveBeenCalledOnce()
    expect(result.messageIds).toEqual(["old-mid", "ig_provider-1"])
    expect(reportPart.mock.calls).toEqual([
      [{ id: "part-2", status: "sending" }],
      [
        {
          id: "part-2",
          status: "accepted",
          providerMessageId: "ig_provider-1",
        },
      ],
    ])
  })

  test("sendFlowStep (sendText) returns the Send API message_id", async () => {
    const result = await sendFlowStep({
      ctx,
      data: {
        contact,
        step: {
          id: "step-1",
          nodeId: "node-1",
          stepType: "sendText",
          text: "automated reply",
          buttons: [],
        },
      },
    } as never)

    expect(mockSendInstagramMessage).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ messageIds: ["ig_provider-1"] })
  })
})
