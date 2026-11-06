import { z } from "zod"
import { esc } from "./base-template"

export const mailElementTypes = z.enum([
  "heading",
  "text",
  "image",
  "button",
  "spacing",
  "code",
  "line",
])
export type MailElementType = z.infer<typeof mailElementTypes>

export const mailElementSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.enum([
      mailElementTypes.enum.heading,
      mailElementTypes.enum.text,
      mailElementTypes.enum.code,
    ]),
    text: z.string(),
  }),
  z.object({
    type: z.enum([mailElementTypes.enum.image]),
    url: z.string().optional(),
  }),
  z.object({
    type: z.enum([mailElementTypes.enum.line, mailElementTypes.enum.spacing]),
  }),
  z.object({
    type: z.literal(mailElementTypes.enum.button),
    label: z.string().optional(),
    url: z.string().optional(),
  }),
])
export type MailElementSchema = z.infer<typeof mailElementSchema>

export const elements = z.array(mailElementSchema)

export type DynamicEmailProps = {
  brandName: string
  subject: string
  preheader: string
  elements: MailElementSchema[]
}

export function elementToMjml(element: MailElementSchema): string {
  switch (element.type) {
    // mj-raw passes content through as raw HTML — intentionally unescaped so that
    // HTML anchors (e.g. the unsubscribe link placeholder) render correctly.
    // Email clients strip dangerous tags (<script>, on* handlers) natively.
    case "heading":
      return `
        <mj-section padding="14px 28px 10px 28px">
          <mj-column>
            <mj-raw>
              <div style="font-size:20px;font-weight:700;color:#17231e;line-height:28px;padding:0;">
                ${element.text}
              </div>
            </mj-raw>
          </mj-column>
        </mj-section>`

    case "text":
      return `
        <mj-section padding="6px 28px">
          <mj-column>
            <mj-raw>
              <div style="font-size:16px;color:#3c3f44;line-height:24px;padding:0;">
                ${element.text}
              </div>
            </mj-raw>
          </mj-column>
        </mj-section>`

    case "code":
      return `
        <mj-section padding="6px 28px">
          <mj-column>
            <mj-raw>
              <div style="font-family:monospace,'Courier New';font-size:14px;color:#3c3f44;line-height:22px;background-color:#f0f5f2;padding:12px;border-radius:8px;">
                ${esc(element.text).replace(/\n/g, "<br />")}
              </div>
            </mj-raw>
          </mj-column>
        </mj-section>`

    case "image":
      return element.url
        ? `
        <mj-section padding="10px 28px">
          <mj-column>
            <mj-image src="${esc(element.url)}" alt="" />
          </mj-column>
        </mj-section>`
        : ""

    case "button":
      return element.url
        ? `
        <mj-section padding="10px 28px 14px 28px">
          <mj-column>
            <mj-button background-color="#278f63" color="#ffffff" font-size="14px"
              font-weight="700" border-radius="8px" padding="12px 26px" href="${esc(element.url)}">
              ${esc(element.label ?? "Hacé clic acá")}
            </mj-button>
          </mj-column>
        </mj-section>`
        : ""

    case "line":
      return `
        <mj-section padding="0 28px">
          <mj-column>
            <mj-divider border-color="#e3ece6" border-width="1px" />
          </mj-column>
        </mj-section>`

    case "spacing":
      return `<mj-section padding="4px 28px" />`

    default:
      return ""
  }
}

export function buildMjmlTemplate(props: DynamicEmailProps): string {
  const { elements: els } = props
  const bodyElements = els.map(elementToMjml).join("\n")

  return `
    <mjml>
      <mj-head>
        <mj-preview>
          ${esc(props.preheader)}
        </mj-preview>
        <mj-attributes>
          <mj-all font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif" />
        </mj-attributes>
      </mj-head>
      <mj-body background-color="#f7f9f8">
        <mj-wrapper background-color="#ffffff" border="1px solid #e3ece6" border-radius="12px">
          <mj-section padding="0" background-color="#278f63">
            <mj-column>
              <mj-spacer height="4px" />
            </mj-column>
          </mj-section>
          ${bodyElements}
          <mj-section padding="10px 28px 18px 28px">
            <mj-column>
              <mj-text font-size="12px" color="#64756c" padding="0">⚡ Hecho con chatbotx.io</mj-text>
            </mj-column>
          </mj-section>
        </mj-wrapper>
      </mj-body>
    </mjml>
  `
}
