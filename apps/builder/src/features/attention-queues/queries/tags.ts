import "server-only"

import { tagService } from "@chatbotx.io/business"
import { assertCurrentUserCanAccessChatbot } from "@/lib/auth/utils"

export async function listAttentionQueueTagOptions(input: {
  workspaceId: string
}) {
  await assertCurrentUserCanAccessChatbot(input.workspaceId)
  return await tagService.listOptions({ workspaceId: input.workspaceId })
}
