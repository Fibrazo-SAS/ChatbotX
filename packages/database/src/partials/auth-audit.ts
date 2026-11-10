import { z } from "zod"

/** Permanent authentication-event catalog. Sibling auth tickets add call sites. */
export const authAuditEventValues = [
  "sign_in_success",
  "sign_in_rejected",
  "email_magic_link_requested",
  "email_magic_link_used",
  "sign_out",
  "sign_out_inactivity",
  "access_link_requested",
  "access_link_used",
  "access_link_expired",
  "password_reset_requested",
  "password_reset_completed",
  "password_reset_failed",
  "account_locked",
  "account_unlocked",
  "user_deactivated",
  "recaptcha_disabled",
  "recaptcha_enabled",
] as const
export const authAuditEvents = z.enum(authAuditEventValues)
export type AuthAuditEvent = z.infer<typeof authAuditEvents>

export const authAuditResultValues = ["success", "rejected"] as const
export const authAuditResults = z.enum(authAuditResultValues)
export type AuthAuditResult = z.infer<typeof authAuditResults>

export const authAuditMethodValues = ["google", "email", "access_link"] as const
export const authAuditMethods = z.enum(authAuditMethodValues)
export type AuthAuditMethod = z.infer<typeof authAuditMethods>

export const authAuditChannelValues = ["email", "phone", "whatsapp"] as const
export const authAuditChannels = z.enum(authAuditChannelValues)
export type AuthAuditChannel = z.infer<typeof authAuditChannels>

export const authAuditCountryValues = ["co", "ar", "unknown"] as const
export const authAuditCountries = z.enum(authAuditCountryValues)
export type AuthAuditCountry = z.infer<typeof authAuditCountries>
