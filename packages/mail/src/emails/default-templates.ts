import { buildSystemEmail } from "./base-template"
import {
  buildAccountCredentialsMjml,
  DEFAULT_ACCOUNT_CREDENTIALS_SUBJECT,
} from "./sign-up-credentials"

function buildDefaultMjml(subject: string, bodyMjml: string): string {
  return buildSystemEmail(
    {
      brandName: "{{brandName}}",
      brandLogoUrl: "{{brandLogoUrl}}",
      brandUrl: "{{brandUrl}}",
      subject,
    },
    bodyMjml,
  )
}

export const DEFAULT_SIGNUP_SUBJECT =
  "Bienvenido a {{brandName}} — creá tu contraseña"

export const SIGNUP_BODY_MJML = `<mj-section padding="0 28px 16px 28px">
      <mj-column>
        <mj-text padding="0 0 8px 0">Hola {{userName}},</mj-text>
        <mj-text padding="0">
          Tu cuenta de {{brandName}} fue creada. Hacé clic en el botón de abajo
          para verificar tu correo y definir tu contraseña.
        </mj-text>
      </mj-column>
    </mj-section>
    <mj-section padding="0 28px 16px 28px">
      <mj-column>
        <mj-button href="{{verificationUrl}}" align="left">Verificar correo y definir contraseña</mj-button>
        <mj-text padding="8px 0 0 0" font-size="13px" color="#64756c">
          O usá este link: <a href="{{verificationUrl}}" style="color:#278f63">{{verificationUrl}}</a>
        </mj-text>
      </mj-column>
    </mj-section>
    <mj-section padding="0 28px 16px 28px">
      <mj-column>
        <mj-text padding="0" font-size="14px" color="#64756c">
          Este link vence en 24 horas y solo puede usarse una vez.
          Si no esperabas este correo, podés ignorarlo con seguridad.
        </mj-text>
      </mj-column>
    </mj-section>`

export const DEFAULT_SIGNUP_TEMPLATE = buildDefaultMjml(
  DEFAULT_SIGNUP_SUBJECT,
  SIGNUP_BODY_MJML,
)

export const DEFAULT_FORGOT_PASSWORD_SUBJECT = "Restablecer tu contraseña"

export const FORGOT_PASSWORD_BODY_MJML = `<mj-section padding="0 28px 16px 28px">
      <mj-column>
        <mj-text padding="0 0 8px 0">Hola {{userName}},</mj-text>
        <mj-text padding="0">
          Recibimos una solicitud para restablecer la contraseña de tu cuenta.
          Hacé clic en el botón de abajo para crear una nueva contraseña.
        </mj-text>
      </mj-column>
    </mj-section>
    <mj-section padding="0 28px 16px 28px">
      <mj-column>
        <mj-button href="{{resetPasswordUrl}}" align="left">Restablecer contraseña</mj-button>
        <mj-text padding="8px 0 0 0" font-size="13px" color="#64756c">
          O usá este link: <a href="{{resetPasswordUrl}}" style="color:#278f63">{{resetPasswordUrl}}</a>
        </mj-text>
      </mj-column>
    </mj-section>
    <mj-section padding="0 28px 16px 28px">
      <mj-column>
        <mj-text padding="0" font-size="14px" color="#64756c">
          Este link vence en 1 hora. Si no pediste restablecer tu contraseña,
          podés ignorar este correo: tu contraseña no cambiará.
        </mj-text>
      </mj-column>
    </mj-section>`

export const DEFAULT_FORGOT_PASSWORD_TEMPLATE = buildDefaultMjml(
  DEFAULT_FORGOT_PASSWORD_SUBJECT,
  FORGOT_PASSWORD_BODY_MJML,
)

export const DEFAULT_MAGIC_LINK_SUBJECT = "Ingresar a {{brandName}}"

export const MAGIC_LINK_BODY_MJML = `<mj-section padding="0 28px 16px 28px">
      <mj-column>
        <mj-text padding="0 0 8px 0">Hola {{userName}},</mj-text>
        <mj-text padding="0">
          Hacé clic en el botón de abajo para ingresar de forma segura a tu
          cuenta de {{brandName}}. Este link vence en 15 minutos y solo puede
          usarse una vez.
        </mj-text>
      </mj-column>
    </mj-section>
    <mj-section padding="0 28px 16px 28px">
      <mj-column>
        <mj-button href="{{magicUrl}}" align="left">Ingresar a {{brandName}}</mj-button>
        <mj-text padding="8px 0 0 0" font-size="13px" color="#64756c">
          O usá este link: <a href="{{magicUrl}}" style="color:#278f63">{{magicUrl}}</a>
        </mj-text>
      </mj-column>
    </mj-section>
    <mj-section padding="0 28px 16px 28px">
      <mj-column>
        <mj-text padding="0" font-size="14px" color="#64756c">
          Si no pediste este correo, podés ignorarlo con seguridad.
        </mj-text>
      </mj-column>
    </mj-section>`

export const DEFAULT_MAGIC_LINK_TEMPLATE = buildDefaultMjml(
  DEFAULT_MAGIC_LINK_SUBJECT,
  MAGIC_LINK_BODY_MJML,
)

export const DEFAULT_ACCOUNT_CREDENTIALS_TEMPLATE = buildAccountCredentialsMjml(
  {
    brandName: "{{brandName}}",
    brandLogoUrl: "{{brandLogoUrl}}",
    brandUrl: "{{brandUrl}}",
    subject: DEFAULT_ACCOUNT_CREDENTIALS_SUBJECT,
    userName: "{{userName}}",
    loginEmail: "{{loginEmail}}",
    initialPassword: "{{initialPassword}}",
    signInUrl: "{{signInUrl}}",
  },
)
