import type { CustomFieldType } from "@chatbotx.io/database/partials"
import { customFieldTypes } from "@chatbotx.io/database/partials"
import { zodFieldName } from "@chatbotx.io/flow-config"
import { zodBigintAsString } from "@chatbotx.io/utils"
import { z } from "zod"

/** Historical ceiling for text values; unchanged. */
const MAX_TEXT_VALUE_LENGTH = 1000
/**
 * JSON payloads are configuration blobs, not labels — the whole point of the
 * type is holding something bigger. Mirrors `CUSTOM_FIELD_JSON_MAX_BYTES`;
 * the service re-checks the exact byte size.
 */
const MAX_JSON_VALUE_LENGTH = 64 * 1024

export const botFieldFields = z.object({
  // Global variables are always uppercase: they live at workspace level and
  // must never be mistaken for a contact field or a system field.
  name: zodFieldName().transform((name) => name.trim().toUpperCase()),
  type: customFieldTypes,
  value: z.string().trim().max(MAX_JSON_VALUE_LENGTH).nullable(),
  description: z.string().max(1000).nullable(),
  folderId: zodBigintAsString().nullish(),
})

const validateValueLength = (
  value: { type?: CustomFieldType; value?: string | null },
  ctx: z.RefinementCtx,
) => {
  const limit =
    value.type === "json" ? MAX_JSON_VALUE_LENGTH : MAX_TEXT_VALUE_LENGTH
  if (value.value && value.value.length > limit) {
    ctx.addIssue({
      code: "custom",
      path: ["value"],
      message: `Value must be at most ${limit} characters for this field type`,
    })
  }
}

export const createBotFieldRequest =
  botFieldFields.superRefine(validateValueLength)
export type CreateBotFieldRequest = z.infer<typeof createBotFieldRequest>

export const updateBotFieldRequest = botFieldFields
  .partial()
  .superRefine(validateValueLength)
export type UpdateBotFieldRequest = z.infer<typeof updateBotFieldRequest>
