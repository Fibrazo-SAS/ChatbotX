import type { OutgoingMessage } from "@chatbotx.io/sdk"
import { describe, expect, test } from "vitest"
import { convertMessageToWhatsappMessage } from "../src/handlers/message/outgoing-message"

const imageMessage = (attributes: Record<string, unknown> | null) =>
  ({
    contentType: "text",
    text: "caption",
    contentAttributes: attributes,
    attachments: [{ fileType: "image", url: "https://example.test/a.jpg" }],
  }) as OutgoingMessage

describe("WhatsApp saved reply image caption", () => {
  test("sends one captioned image for a marked saved-reply image row", () => {
    const messages = Array.from(
      convertMessageToWhatsappMessage(
        imageMessage({ savedReplyImageCaption: true }),
      ),
    )
    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatchObject({ _type: "image", caption: "caption" })
  })

  test("keeps ordinary text and media as separate provider messages", () => {
    const messages = Array.from(
      convertMessageToWhatsappMessage(imageMessage(null)),
    )
    expect(messages.map((message) => message?._type)).toEqual(["text", "image"])
  })
})
