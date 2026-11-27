import "server-only"

import { inactivityMarkerService } from "@chatbotx.io/business"
import { assertWorkspaceSuperAdmin } from "@/lib/auth/assert-workspace-super-admin"
import { inactivityMarkerWorkspaceId } from "../schema/action"

export async function listInactivityMarkers(input: { workspaceId: string }) {
  const workspaceId = inactivityMarkerWorkspaceId.parse(input.workspaceId)
  await assertWorkspaceSuperAdmin(workspaceId)
  return await inactivityMarkerService.list({ workspaceId })
}
