"use server"

import { authAuditService, userService } from "@chatbotx.io/business"
import { forbidden } from "next/navigation"
import { getCurrentUserId } from "@/lib/auth/utils"
import { listAuthAuditRequestSchema } from "../schema"

/** Server-function boundary: layout checks never authorize direct calls here. */
export async function listAuthAuditLogs(input: unknown) {
  const userId = await getCurrentUserId()
  if (!(userId && (await userService.canViewAuthAudit(userId)))) {
    forbidden()
  }
  const { filters, cursor, asOf } = listAuthAuditRequestSchema.parse(input)
  const snapshot = asOf ? new Date(asOf) : new Date()
  const result = await authAuditService.listAuthAuditLogs({
    filters: {
      ...filters,
      from: filters.from ? new Date(filters.from) : undefined,
      to: filters.to ? new Date(filters.to) : undefined,
    },
    cursor,
    asOf: snapshot,
    limit: 25,
  })
  return { ...result, asOf: snapshot.toISOString() }
}
