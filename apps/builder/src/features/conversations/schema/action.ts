import { zodBigintAsString } from "@chatbotx.io/utils"
import { z } from "zod"

export const assignConversationSchema = z.object({
  contactIds: z.array(zodBigintAsString()),
  assignedId: z.string().trim().min(1).nullable(),
})
export type AssignConversationSchema = z.infer<typeof assignConversationSchema>

export const transferConversationSchema = z.object({
  conversationId: zodBigintAsString(),
  recipientUserId: zodBigintAsString(),
})

export const takeConversationSchema = z.object({
  conversationId: zodBigintAsString(),
  expectedAssignedUserId: zodBigintAsString().nullable(),
  expectedAssignedInboxTeamId: zodBigintAsString().nullable(),
})

export const releaseConversationSchema = z.object({
  conversationId: zodBigintAsString(),
  expectedAssignedUserId: zodBigintAsString().nullable(),
  expectedAssignedInboxTeamId: zodBigintAsString().nullable(),
})

export const assignConversationQueueSchema = z.object({
  conversationId: zodBigintAsString(),
  inboxTeamId: zodBigintAsString(),
  expectedAssignedUserId: zodBigintAsString().nullable(),
  expectedAssignedInboxTeamId: zodBigintAsString().nullable(),
})

export const postponeConversationSchema = z.object({
  conversationId: zodBigintAsString(),
  hours: z.union([z.literal(1), z.literal(4), z.literal(8), z.literal(12)]),
  expectedAssignedUserId: zodBigintAsString().nullable(),
  expectedAssignedInboxTeamId: zodBigintAsString().nullable(),
})

export const reactivateConversationSchema = z.object({
  conversationId: zodBigintAsString(),
  expectedPostponedUntil: z.coerce.date(),
  expectedAssignedUserId: zodBigintAsString().nullable(),
  expectedAssignedInboxTeamId: zodBigintAsString().nullable(),
})

export type TransferAdvisor = {
  userId: string
  name: string
  assignedChatCount: number
}
