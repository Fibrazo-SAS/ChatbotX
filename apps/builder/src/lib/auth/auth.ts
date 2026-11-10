import { createAuth } from "@chatbotx.io/auth/server"
import { recordAuthAuditEvent } from "./auth-audit-origin"
import { onUserCreated } from "./on-user-created"

export const auth = createAuth({
  onUserCreated,
  onAuthAuditEvent: recordAuthAuditEvent,
})
