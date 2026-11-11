import { beforeEach, expect, test, vi } from "vitest"

const state = vi.hoisted(() => ({
  primary: vi.fn(),
  fallback: vi.fn(),
}))

vi.mock("../src/keys", () => ({
  keys: () => ({
    SMTP_FROM: "noreply@example.com",
    SMTP_FALLBACK_SERVER: "smtp://fallback",
  }),
}))
vi.mock("../src/transport", () => ({
  createSmtpTransporter: () => ({ sendMail: state.primary }),
  createSmtpTransporterFromUrl: () => ({ sendMail: state.fallback }),
}))

const { sendAuthAuditExportEmail } = await import("../src/index")

beforeEach(() => {
  state.primary.mockReset()
  state.fallback.mockReset()
})

test("attaches the exact UTF-8 CSV to the requesting address", async () => {
  const csv = Buffer.from('\uFEFF"userName"\r\n"Muñoz 東京"\r\n', "utf8")

  await sendAuthAuditExportEmail("requester@example.com", csv, "123")

  expect(state.primary).toHaveBeenCalledWith(
    expect.objectContaining({
      to: "requester@example.com",
      from: "noreply@example.com",
      attachments: [
        expect.objectContaining({
          filename: "auditoria-autenticaciones-123.csv",
          content: csv,
          contentType: "text/csv; charset=utf-8",
        }),
      ],
    }),
  )
})

test("does not resend confidential attachments through fallback after ambiguous SMTP failure", async () => {
  state.primary.mockRejectedValueOnce(new Error("SMTP timeout"))

  await expect(
    sendAuthAuditExportEmail(
      "requester@example.com",
      Buffer.from("data"),
      "123",
    ),
  ).rejects.toThrow("SMTP timeout")
  expect(state.fallback).not.toHaveBeenCalled()
})
