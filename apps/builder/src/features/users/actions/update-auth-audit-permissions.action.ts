"use server"

import { userService } from "@chatbotx.io/business"
import { superAdminActionClient } from "@/lib/safe-action"
import { updateAuthAuditPermissionsRequest } from "../schema/platform-user"

export const updateAuthAuditPermissionsAction = superAdminActionClient
  .inputSchema(updateAuthAuditPermissionsRequest)
  .action(async ({ ctx, parsedInput }) => {
    await userService.updateAuthAuditPermissions({
      ...parsedInput,
      actorId: ctx.user.id,
    })
    return { ok: true }
  })
