import {
  authAuditCountries,
  authAuditEvents,
  authAuditMethods,
  authAuditResults,
} from "@chatbotx.io/database/partials"
import { z } from "zod"

const filterText = z.string().trim().max(200).optional()
const PRECISE_CURSOR_DATE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/

/** Snapshot shared by consultation and email export. Timestamps are UTC ISO. */
export const authAuditFiltersSchema = z
  .object({
    user: filterText,
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
    country: authAuditCountries.optional(),
    event: authAuditEvents.optional(),
    result: authAuditResults.optional(),
    reason: filterText,
    method: authAuditMethods.optional(),
    ipAddress: filterText,
  })
  .refine(
    (filters) =>
      !(filters.from && filters.to) ||
      new Date(filters.from).getTime() <= new Date(filters.to).getTime(),
  )

export type AuthAuditFilterValues = z.infer<typeof authAuditFiltersSchema>

export const listAuthAuditRequestSchema = z.object({
  filters: authAuditFiltersSchema.default({}),
  asOf: z.iso.datetime({ offset: true }).optional(),
  cursor: z
    .object({
      createdAt: z.iso.datetime({ offset: true }).regex(PRECISE_CURSOR_DATE),
      id: z.string().regex(/^\d+$/),
    })
    .optional(),
})
