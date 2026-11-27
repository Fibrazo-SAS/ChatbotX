import "server-only"

import { chatSettingsService } from "@chatbotx.io/business"
import { assertCurrentUserCanAccessChatbot } from "@/lib/auth/utils"

export async function getChatSettings(input: { workspaceId: string }) {
  await assertCurrentUserCanAccessChatbot(input.workspaceId)
  return await chatSettingsService.get({ workspaceId: input.workspaceId })
}
