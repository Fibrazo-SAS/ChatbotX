import {
  conversationTypeDatabaseId,
  conversationTypeSettingsSchema,
  createConversationTypeSchema,
} from "@chatbotx.io/database/partials"
import { z } from "zod"

export const conversationTypeWorkspaceParams: [
  typeof conversationTypeDatabaseId,
] = [conversationTypeDatabaseId]
export const createConversationTypeRequest = createConversationTypeSchema
export const updateConversationTypeRequest = z
  .object({
    id: conversationTypeDatabaseId,
    settings: conversationTypeSettingsSchema,
  })
  .strict()
export const deleteConversationTypeRequest = z
  .object({ id: conversationTypeDatabaseId })
  .strict()
export const deleteConversationTypesRequest = z
  .object({
    ids: z
      .array(conversationTypeDatabaseId)
      .min(1)
      .refine((ids) => new Set(ids).size === ids.length),
  })
  .strict()
export const conversationTypeQueryRequest = z
  .object({ workspaceId: conversationTypeDatabaseId })
  .strict()
