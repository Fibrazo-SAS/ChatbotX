export type BaseEmailProps = {
  brandName: string
  brandLogoUrl: string
  brandUrl: string
  subject: string
}

export function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

export function buildSystemEmail(
  props: BaseEmailProps,
  bodyMjml: string,
): string {
  const { brandName, brandLogoUrl, brandUrl, subject } = props

  return `
<mjml>
  <mj-head>
    <mj-preview>${esc(subject)}</mj-preview>
    <mj-attributes>
      <mj-all font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif" />
      <mj-text font-size="16px" color="#3c3f44" line-height="24px" />
      <mj-button background-color="#278f63" color="#ffffff" font-size="14px" font-weight="700" border-radius="8px" padding="12px 26px" />
    </mj-attributes>
  </mj-head>
  <mj-body background-color="#f7f9f8">
    <mj-wrapper
      background-color="#ffffff"
      border="1px solid #e3ece6"
      border-radius="12px"
    >
      <mj-section padding="0" background-color="#278f63">
        <mj-column>
          <mj-spacer height="4px" />
        </mj-column>
      </mj-section>
      <mj-section padding="26px 28px 0 28px">
        <mj-column>
          <mj-image width="75px" height="45px" src="${esc(brandLogoUrl)}" alt="${esc(brandName)}" href="${esc(brandUrl)}" align="left" />
        </mj-column>
      </mj-section>
      <mj-section padding="12px 28px 4px 28px">
        <mj-column>
          <mj-text font-size="26px" font-weight="700" color="#17231e" line-height="34px" padding="0">
            ${esc(subject)}
          </mj-text>
        </mj-column>
      </mj-section>
      ${bodyMjml}
      <mj-section padding="0 28px">
        <mj-column>
          <mj-divider border-color="#e3ece6" border-width="1px" />
        </mj-column>
      </mj-section>
      <mj-section padding="12px 28px 24px 28px">
        <mj-column>
          <mj-text padding="0" color="#64756c" font-size="14px">Saludos,</mj-text>
          <mj-text padding="0" color="#64756c" font-size="14px" font-weight="700">El equipo de ${esc(brandName)}</mj-text>
        </mj-column>
      </mj-section>
    </mj-wrapper>
  </mj-body>
</mjml>`
}
