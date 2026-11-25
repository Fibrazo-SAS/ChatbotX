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

export type TransferAdvisor = {
  userId: string
  name: string
  assignedChatCount: number
}
