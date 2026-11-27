"use server"

import { inactivityMarkerService } from "@chatbotx.io/business"
import { assertWorkspaceSuperAdmin } from "@/lib/auth/assert-workspace-super-admin"
import { workspaceActionClient } from "@/lib/safe-action"
import {
  inactivityMarkerWorkspaceParams,
  saveInactivityMarkerRequest,
} from "../schema/action"

export const saveInactivityMarkerAction = workspaceActionClient
  .bindArgsSchemas(inactivityMarkerWorkspaceParams)
  .inputSchema(saveInactivityMarkerRequest)
  .action(async ({ bindArgsParsedInputs: [workspaceId], parsedInput }) => {
    await assertWorkspaceSuperAdmin(workspaceId)
    const settings = await inactivityMarkerService.save({
      workspaceId,
      settings: parsedInput,
    })
    return { settings }
  })
