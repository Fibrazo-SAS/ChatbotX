import "server-only"

import { conversationService } from "@chatbotx.io/business"
import { assertWorkspaceSuperAdmin } from "@/lib/auth/assert-workspace-super-admin"

export async function countGeneralWaiting(input: { workspaceId: string }) {
  await assertWorkspaceSuperAdmin(input.workspaceId)
  return await conversationService.countHumanAttentionWaiting({
    workspaceId: input.workspaceId,
    assignedInboxTeamId: null,
  })
}
