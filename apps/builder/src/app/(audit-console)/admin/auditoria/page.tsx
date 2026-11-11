import { userService } from "@chatbotx.io/business"
import { AuthAuditConsole } from "@/features/auth-audit/components/auth-audit-console"
import { listAuthAuditLogs } from "@/features/auth-audit/queries/list-auth-audit-logs"
import { getCurrentUserId } from "@/lib/auth/utils"

export default async function AuthAuditPage() {
  const userId = await getCurrentUserId()
  // The layout gates the route; the list function performs its own authorization.
  const [initial, canExport] = await Promise.all([
    listAuthAuditLogs({ filters: {} }),
    userId ? userService.canExportAuthAudit(userId) : Promise.resolve(false),
  ])
  return <AuthAuditConsole canExport={canExport} initial={initial} />
}
