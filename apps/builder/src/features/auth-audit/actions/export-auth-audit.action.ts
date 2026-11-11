"use server"

import { userService } from "@chatbotx.io/business"
import { ChatbotXException } from "@chatbotx.io/business/errors"
import { createId } from "@chatbotx.io/utils"
import {
  DefaultJobAction,
  defaultQueue,
  jobExportAuthAuditDataSchema,
} from "@chatbotx.io/worker-config"
import { z } from "zod"
import { authActionClient } from "@/lib/safe-action"
import { authAuditFiltersSchema } from "../schema"

const exportAuthAuditRequestSchema = z.object({
  filters: authAuditFiltersSchema.default({}),
  asOf: z.iso.datetime({ offset: true }).optional(),
})

export const exportAuthAuditAction = authActionClient
  .inputSchema(exportAuthAuditRequestSchema)
  .action(async ({ ctx: { user }, parsedInput }) => {
    // This is a fresh server-side read, not a claim from the client's session.
    if (!(await userService.canExportAuthAudit(user.id))) {
      throw new ChatbotXException(
        "Unauthorized",
        "authAuditExportForbidden",
        403,
      )
    }

    const requestId = createId()
    // Keep the consultation's server-generated snapshot through pagination and
    // export. Never let a forged future boundary include events not yet viewed.
    const asOf = parsedInput.asOf ?? new Date().toISOString()
    if (new Date(asOf).getTime() > Date.now()) {
      throw new ChatbotXException("Invalid audit export snapshot")
    }
    const data = jobExportAuthAuditDataSchema.parse({
      requestId,
      requestedUserId: user.id,
      asOf,
      filters: parsedInput.filters,
    })

    await defaultQueue.add(
      DefaultJobAction.exportAuthAudit,
      { type: DefaultJobAction.exportAuthAudit, data },
      { jobId: `auth-audit-export-${requestId}` },
    )

    return { requestId }
  })
