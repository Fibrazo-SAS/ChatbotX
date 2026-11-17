import { describe, expect, test } from "vitest"
import { renderSavedReplyText } from "../format"

const text = (value: string, marks?: { type: string }[]) => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
})

const paragraph = (content: unknown[]) => ({ type: "paragraph", content })

const doc = (content: unknown[]) => ({ type: "doc", content })

describe("renderSavedReplyText", () => {
  test("maps inline marks to WhatsApp markers", () => {
    const document = doc([
      paragraph([
        text("Hola "),
        text("negrita", [{ type: "bold" }]),
        text(" y "),
        text("cursiva", [{ type: "italic" }]),
        text(" y "),
        text("tachado", [{ type: "strike" }]),
        text(" y "),
        text("codigo", [{ type: "code" }]),
      ]),
    ])

    expect(renderSavedReplyText(document, "whatsapp")).toBe(
      "Hola *negrita* y _cursiva_ y ~tachado~ y ```codigo```",
    )
  })

  test("renders bullet and ordered lists on separate lines", () => {
    const list = (type: string, items: string[]) => ({
      type,
      content: items.map((item) => ({
        type: "listItem",
        content: [paragraph([text(item)])],
      })),
    })

    const document = doc([
      list("bulletList", ["uno", "dos"]),
      list("orderedList", ["tres", "cuatro"]),
    ])

    expect(renderSavedReplyText(document, "whatsapp")).toBe(
      "• uno\n• dos\n\n1. tres\n2. cuatro",
    )
  })

  test("prefixes quotes and appends link targets", () => {
    const document = doc([
      {
        type: "blockquote",
        content: [paragraph([text("cita")])],
      },
      paragraph([
        text("Ver docs", [{ type: "link" }]),
        {
          type: "text",
          text: " aquí",
          marks: [{ type: "link", attrs: { href: "https://chatbotx.io" } }],
        },
      ]),
    ])

    expect(renderSavedReplyText(document, "whatsapp")).toBe(
      "> cita\n\nVer docs aquí (https://chatbotx.io)",
    )
  })

  test("breaks literal markers so they are not read as formatting", () => {
    const document = doc([paragraph([text("2 * 3 _x_ ~y~")])])
    const rendered = renderSavedReplyText(document, "whatsapp")

    expect(rendered).toBe("2 *\u200B 3 _\u200Bx_\u200B ~\u200By~\u200B")
    expect(rendered).not.toContain("* 3 _x_")
  })

  test("keeps plain targets free of markers", () => {
    const document = doc([
      paragraph([text("Hola "), text("mundo", [{ type: "bold" }])]),
    ])

    expect(renderSavedReplyText(document, "plain")).toBe("Hola mundo")
  })

  test("joins paragraphs with a blank line", () => {
    const document = doc([paragraph([text("uno")]), paragraph([text("dos")])])

    expect(renderSavedReplyText(document, "whatsapp")).toBe("uno\n\ndos")
  })

  test("returns null for missing or malformed documents", () => {
    expect(renderSavedReplyText(null, "whatsapp")).toBeNull()
    expect(renderSavedReplyText({ type: "paragraph" }, "whatsapp")).toBeNull()
    expect(renderSavedReplyText(doc([]), "whatsapp")).toBeNull()
  })
})
