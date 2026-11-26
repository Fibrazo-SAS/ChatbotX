import {
  channelTypes,
  conversationBotCategories,
  conversationStatuses,
} from "@chatbotx.io/database/partials"
import { zodBigintAsString } from "@chatbotx.io/utils"
import { z } from "zod"
import { contactFilterRequest } from "@/features/contact-filter/schema"
import { cursorPaginationRequest } from "@/lib/pagination"

export const conversationCreatedAtRangePresets = [
  "today",
  "yesterday",
  "last7Days",
  "last30Days",
  "custom",
] as const

export const conversationCreatedAtRangePreset = z.enum(
  conversationCreatedAtRangePresets,
)

export const conversationCreatedAtRange = z
  .object({
    preset: conversationCreatedAtRangePreset,
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.preset !== "custom") {
      return
    }

    if (!value.from) {
      ctx.addIssue({
        code: "custom",
        path: ["from"],
      })
    }
    if (!value.to) {
      ctx.addIssue({
        code: "custom",
        path: ["to"],
      })
    }
    if (value.from && value.to && value.from > value.to) {
      ctx.addIssue({
        code: "custom",
        path: ["to"],
      })
    }
  })

export type ConversationCreatedAtRange = z.infer<
  typeof conversationCreatedAtRange
>

export const listConversationsRequest = z.object({
  workspaceId: zodBigintAsString(),
  botCategory: conversationBotCategories.optional(),
  assignedId: z.string().nullable().optional(),
  channel: z.union([channelTypes]).optional(),
  status: z.array(conversationStatuses).optional(),
  keyword: z.string().optional(),
  botEnabled: z.boolean().nullish(),
  channels: z.array(z.union([channelTypes])).optional(),
  unreadOnly: z.boolean().optional(),
  mineOnly: z.boolean().optional(),
  unassignedOnly: z.boolean().optional(),
  postponedOnly: z.boolean().optional(),
  hasOpenSysbrazoTicket: z.boolean().optional(),
  hasMassiveSysbrazoIncident: z.boolean().optional(),
  assigneeId: z.string().nullable().optional(),
  queueId: zodBigintAsString().nullable().optional(),
  whatsappInboxId: zodBigintAsString().nullable().optional(),
  createdAtRange: conversationCreatedAtRange.optional(),
  tags: z
    .array(
      z.enum(["noAdminReply", "unread", "followUp", "archived", "blocked"]),
    )
    .optional(),
  contactFilter: contactFilterRequest.shape.contactFilter.optional(),
  ...cursorPaginationRequest.shape,
})
export type ListConversationsRequest = z.infer<typeof listConversationsRequest>

export type PostDetails = {
  text?: string
  picture?: string
  from?: { id: string; name: string }
  createdAt: string
  link?: string
}
