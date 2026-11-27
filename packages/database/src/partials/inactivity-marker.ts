import { hasValidMarkerThresholdOrder } from "@chatbotx.io/utils/inactivity-marker"
import { countries } from "countries-list"
import { z } from "zod"

export const inactivityMarkerModes = z.enum(["none", "user", "agent", "either"])
export type InactivityMarkerMode = z.infer<typeof inactivityMarkerModes>

export const inactivityMarkerCountrySchema = z
  .string()
  .regex(/^[A-Z]{2}$/)
  .refine((country) => Object.hasOwn(countries, country))

const seconds = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable()

export const inactivityMarkerSettingsSchema = z
  .object({
    countryCode: inactivityMarkerCountrySchema,
    mode: inactivityMarkerModes,
    graySeconds: seconds,
    greenSeconds: seconds,
    yellowSeconds: seconds,
    redSeconds: seconds,
  })
  .strict()
  .superRefine((settings, ctx) => {
    if (settings.mode !== "none") {
      for (const field of [
        "greenSeconds",
        "yellowSeconds",
        "redSeconds",
      ] as const) {
        if (settings[field] === null) {
          ctx.addIssue({ code: "custom", path: [field], message: "required" })
        }
      }
    }
    if (
      settings.yellowSeconds !== null &&
      settings.redSeconds !== null &&
      !hasValidMarkerThresholdOrder(settings.yellowSeconds, settings.redSeconds)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["redSeconds"],
        message: "redMustExceedYellow",
      })
    }
  })

export type InactivityMarkerSettings = z.infer<
  typeof inactivityMarkerSettingsSchema
>
