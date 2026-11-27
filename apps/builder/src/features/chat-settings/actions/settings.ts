"use server"

import {
  type ChatSettingField,
  chatSettingFields,
  chatSettingsService,
  isWorkspaceScheduledForDeletion,
} from "@chatbotx.io/business"
import { ChatbotXException } from "@chatbotx.io/business/errors"
import { z } from "zod"
import { assertWorkspaceSuperAdmin } from "@/lib/auth/assert-workspace-super-admin"
import { workspaceActionClient } from "@/lib/safe-action"

const workspaceId = z.string().regex(/^[1-9]\d{0,18}$/)
const field = z.custom<ChatSettingField>(
  (value) =>
    typeof value === "string" &&
    (chatSettingFields as readonly string[]).includes(value),
)

export const saveChatSettingFieldAction = workspaceActionClient
  .bindArgsSchemas([workspaceId])
  .inputSchema(z.object({ field, enabled: z.boolean() }).strict())
  .action(async ({ bindArgsParsedInputs: [workspaceId], parsedInput, ctx }) => {
    await assertWorkspaceSuperAdmin(workspaceId)
    if (isWorkspaceScheduledForDeletion(ctx.workspace)) {
      throw new ChatbotXException(
        "Workspace deletion scheduled",
        "workspaceScheduledDeletion",
        403,
      )
    }
    return await chatSettingsService.setField({
      workspaceId,
      field: parsedInput.field,
      enabled: parsedInput.enabled,
    })
  })
