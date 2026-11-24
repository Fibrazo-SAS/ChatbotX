import { beforeEach, describe, expect, test, vi } from "vitest"

const { mockPostSignedEnvelope } = vi.hoisted(() => ({
  mockPostSignedEnvelope: vi.fn(),
}))

vi.mock("../src/lib/delivery", () => ({
  postSignedEnvelope: mockPostSignedEnvelope,
}))

const { sendFlowStep, sendMessage, handleMessageStatus } = await import(
  "../src/handlers/message/outgoing-message"
)

const ctx = {
  auth: {
    callbackUrl: "https://example.com/callback",
    signingSecret: "secret",
  },
} as never

const contact = { id: "contact-1", sourceId: "source-1" } as never

describe("api sendFlowStep — sendMultipleImages", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockPostSignedEnvelope.mockResolvedValue({ messageId: "m_1" })
  })

  test("maps every image into contentAttributes.attachments instead of degrading to text", async () => {
    const result = await sendFlowStep({
      ctx,
      data: {
        contact,
        quickReplies: [],
        step: {
          id: "step-1",
          nodeId: "node-1",
          stepType: "sendMultipleImages",
          images: [
            { id: "img-1", mode: "url", url: "https://example.com/a.png" },
            { id: "img-2", mode: "url", url: "https://example.com/b.png" },
            { id: "img-3", mode: "url", url: "https://example.com/c.png" },
          ],
        },
      },
    } as never)

    expect(mockPostSignedEnvelope).toHaveBeenCalledTimes(1)
    const [{ envelope }] = mockPostSignedEnvelope.mock.calls[0]
    expect(envelope.message.text).toBeNull()
    expect(envelope.message.contentAttributes).toEqual({
      attachments: [
        { url: "https://example.com/a.png", fileType: "image" },
        { url: "https://example.com/b.png", fileType: "image" },
        { url: "https://example.com/c.png", fileType: "image" },
      ],
    })
    expect(result).toEqual({ messageIds: ["m_1"] })
  })
})

describe("api sendMessage delivery correlation", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockPostSignedEnvelope.mockResolvedValue({ messageId: "provider-1" })
  })

  test("registers the part before posting the signed correlation", async () => {
    const reportPart = vi.fn().mockResolvedValue(undefined)
    const callbackDataForPart = vi.fn().mockReturnValue("correlation")
    mockPostSignedEnvelope.mockImplementation(({ envelope }) => {
      expect(reportPart).toHaveBeenCalledWith({
        id: "part-1",
        status: "sending",
        providerMessageId: undefined,
      })
      expect(envelope.deliveryCorrelation).toBe("correlation")
      return { messageId: "provider-1" }
    })
    const result = await sendMessage({
      ctx,
      data: {
        contact,
        message: { id: "123", conversationId: "40" },
        deliveryTracking: { callbackDataForPart, reportPart },
      },
    } as never)
    expect(callbackDataForPart).toHaveBeenCalledWith("part-1")
    expect(result.messageIds).toEqual(["provider-1"])
  })

  test("preserves the legacy envelope when tracking is unavailable", async () => {
    await sendMessage({
      ctx,
      data: { contact, message: { id: "123", conversationId: "40" } },
    } as never)
    expect(
      mockPostSignedEnvelope.mock.calls[0]?.[0].envelope,
    ).not.toHaveProperty("deliveryCorrelation")
  })

  test("normalizes the endpoint's messageId for status handlers", async () => {
    const result = await handleMessageStatus({
      ctx,
      data: {
        integrationType: "api",
        integrationIdentifier: "10",
        payload: { messageId: "provider-1", status: "delivered" },
      },
    } as never)
    expect(result?.message.sourceId).toBe("provider-1")
  })
})
