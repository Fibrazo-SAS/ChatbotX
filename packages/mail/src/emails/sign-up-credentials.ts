import { type BaseEmailProps, buildSystemEmail, esc } from "./base-template"

export const DEFAULT_ACCOUNT_CREDENTIALS_SUBJECT =
  "Tu cuenta de {{brandName}} está lista"

export type AccountCredentialsProps = BaseEmailProps & {
  userName: string
  loginEmail: string
  initialPassword: string
  signInUrl: string
}

export function buildAccountCredentialsMjml(
  props: AccountCredentialsProps,
): string {
  const { userName, loginEmail, initialPassword, signInUrl } = props
  const body = `<mj-section padding="0 28px 16px 28px">
      <mj-column>
        <mj-text padding="0 0 8px 0">Hola ${esc(userName)},</mj-text>
        <mj-text padding="0">
          Tu cuenta está lista. Usá estas credenciales para ingresar.
        </mj-text>
      </mj-column>
    </mj-section>
    <mj-section padding="0 28px 16px 28px">
      <mj-column>
        <mj-text padding="0 0 4px 0" font-size="13px" color="#64756c">Correo</mj-text>
        <mj-text padding="0 0 12px 0" font-size="16px" font-weight="700">${esc(loginEmail)}</mj-text>
        <mj-text padding="0 0 4px 0" font-size="13px" color="#64756c">Contraseña temporal</mj-text>
        <mj-text padding="0 0 12px 0" font-size="16px" font-weight="700">${esc(initialPassword)}</mj-text>
        <mj-button href="${esc(signInUrl)}" align="left">Ingresar</mj-button>
      </mj-column>
    </mj-section>
    <mj-section padding="0 28px 16px 28px">
      <mj-column>
        <mj-text padding="0" font-size="14px" color="#64756c">
          Se te va a pedir que cambies esta contraseña la primera vez que ingreses.
        </mj-text>
      </mj-column>
    </mj-section>`

  return buildSystemEmail(props, body)
}
