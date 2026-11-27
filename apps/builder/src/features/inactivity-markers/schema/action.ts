import { inactivityMarkerSettingsSchema } from "@chatbotx.io/database/partials"
import { z } from "zod"
import {
  allCountryCodes,
  UNKNOWN_COUNTRY,
} from "@/features/workspaces/schema/types"

const POSTGRES_ID = /^[1-9]\d{0,18}$/
export const inactivityMarkerWorkspaceId = z
  .string()
  .refine(
    (value) =>
      POSTGRES_ID.test(value) && BigInt(value) <= 9_223_372_036_854_775_807n,
  )

export const saveInactivityMarkerRequest =
  inactivityMarkerSettingsSchema.refine(
    (settings) =>
      settings.countryCode !== UNKNOWN_COUNTRY &&
      allCountryCodes.includes(settings.countryCode),
    { path: ["countryCode"] },
  )

export const inactivityMarkerWorkspaceParams: [
  typeof inactivityMarkerWorkspaceId,
] = [inactivityMarkerWorkspaceId]
