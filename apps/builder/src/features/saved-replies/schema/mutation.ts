import { savedReplyScopes } from "@chatbotx.io/database/partials"
import { zodBigintAsString } from "@chatbotx.io/utils"
import { z } from "zod"
import { savedReplyResource } from "./resource"

export const listSavedRepliesRequest = z.object({
  workspaceId: zodBigintAsString(),
})
export type ListSavedRepliesRequest = z.infer<typeof listSavedRepliesRequest>

export const savedReplyContentRequest = z
  .object({
    name: z.string().trim().min(1).max(200),
    scope: savedReplyScopes,
    inboxTeamId: zodBigintAsString().nullish(),
    shortcut: z.string().trim().max(100).optional(),
    text: z.string().trim().min(1).max(4096),
    textDocument: z.record(z.string(), z.unknown()).nullish(),
    imageFileId: zodBigintAsString().nullish(),
    removeImage: z.boolean().optional(),
    secondText: z.string().trim().max(1024).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.scope === "team" && !value.inboxTeamId) {
      ctx.addIssue({
        code: "custom",
        path: ["inboxTeamId"],
        message: "A team reply requires an inbox team",
      })
    }
    if (value.scope === "mine" && value.inboxTeamId) {
      ctx.addIssue({
        code: "custom",
        path: ["inboxTeamId"],
        message: "A personal reply cannot be assigned to an inbox team",
      })
    }
  })

export const createSavedReplyRequest = savedReplyContentRequest
export type CreateSavedReplyRequest = z.infer<typeof createSavedReplyRequest>

export const editSavedReplyRequest = savedReplyContentRequest
export type EditSavedReplyRequest = z.infer<typeof editSavedReplyRequest>

export const deleteSavedReplyRequest = z.object({
  id: zodBigintAsString(),
})
export type DeleteSavedReplyRequest = z.infer<typeof deleteSavedReplyRequest>

export const listSavedReplyResponse = z.object({
  data: z.array(savedReplyResource),
})
export type ListSavedReplyResponse = z.infer<typeof listSavedReplyResponse>
