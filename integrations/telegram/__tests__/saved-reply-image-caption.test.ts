import { beforeEach, describe, expect, test, vi } from "vitest"

const { mockSendTelegramMessage, mockSendTelegramPhoto } = vi.hoisted(() => ({
  mockSendTelegramMessage: vi.fn(),
  mockSendTelegramPhoto: vi.fn(),
}))

vi.mock("../src/apis/bot", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/apis/bot")>()),
  sendTelegramMessage: mockSendTelegramMessage,
  sendTelegramPhoto: mockSendTelegramPhoto,
}))

vi.mock("../src/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

const { sendMessage } = await import("../src/handlers/message/outgoing-message")

const ctx = { auth: { secretText: "tok" } } as never
const contact = { sourceId: "chat-1" } as never

const composedMessage = (contentAttributes: Record<string, unknown> | null) =>
  ({
    id: "msg-1",
    contentType: "text",
    text: "Texto 3",
    contentAttributes,
    attachments: [
      {
        fileType: "image",
        mimeType: "image/png",
        url: "https://example.com/a.png",
      },
    ],
  }) as never

describe("telegram sendMessage — saved reply image caption", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSendTelegramMessage.mockResolvedValue(100)
    mockSendTelegramPhoto.mockResolvedValue(200)
  })

  test("sends one photo with the final text as caption, without a text message", async () => {
    const result = await sendMessage({
      ctx,
      data: {
        contact,
        message: composedMessage({ savedReplyImageCaption: true }),
      },
    } as never)

    expect(mockSendTelegramMessage).not.toHaveBeenCalled()
    expect(mockSendTelegramPhoto).toHaveBeenCalledTimes(1)
    expect(mockSendTelegramPhoto).toHaveBeenCalledWith(ctx.auth, {
      chat_id: "chat-1",
      photo: "https://example.com/a.png",
      caption: "Texto 3",
    })
    expect(result).toEqual({ messageIds: ["200"] })
  })

  test("keeps ordinary text and image as separate provider messages", async () => {
    const result = await sendMessage({
      ctx,
      data: { contact, message: composedMessage(null) },
    } as never)

    expect(mockSendTelegramMessage).toHaveBeenCalledTimes(1)
    expect(mockSendTelegramPhoto).toHaveBeenCalledWith(ctx.auth, {
      chat_id: "chat-1",
      photo: "https://example.com/a.png",
      caption: undefined,
    })
    expect(result).toEqual({ messageIds: ["100", "200"] })
  })
})
