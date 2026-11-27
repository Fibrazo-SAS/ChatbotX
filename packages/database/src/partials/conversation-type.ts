import { z } from "zod"

export const conversationTypeQueueModes = z.enum(["all", "specific"])
export type ConversationTypeQueueMode = z.infer<
  typeof conversationTypeQueueModes
>

export const conversationTypeSegments = z.enum([
  "none",
  "residentialCustomers",
  "businesses",
])
export type ConversationTypeSegment = z.infer<typeof conversationTypeSegments>

const POSTGRES_ID_PATTERN = /^[1-9]\d{0,18}$/
export const conversationTypeDatabaseId = z
  .string()
  .refine(
    (value) =>
      POSTGRES_ID_PATTERN.test(value) &&
      BigInt(value) <= 9_223_372_036_854_775_807n,
  )

export const conversationTypeSettingsSchema = z
  .object({
    name: z.string().trim().min(1),
    segment: conversationTypeSegments.default("none"),
    // Segment selection is persisted separately; evaluation is not implemented.
    condition: z.null(),
    queueMode: conversationTypeQueueModes,
    queueIds: z.array(conversationTypeDatabaseId),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      (value.queueMode === "all" && value.queueIds.length > 0) ||
      new Set(value.queueIds).size !== value.queueIds.length
    ) {
      ctx.addIssue({ code: "custom", path: ["queueIds"] })
    }
  })

export const createConversationTypeSchema = z
  .object({
    typeId: z.string().trim().min(1),
    settings: conversationTypeSettingsSchema,
  })
  .strict()

export type ConversationTypeSettings = z.input<
  typeof conversationTypeSettingsSchema
>
export type CreateConversationType = z.input<
  typeof createConversationTypeSchema
>
