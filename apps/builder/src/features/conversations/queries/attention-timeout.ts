import type { SenderType } from "@chatbotx.io/database/partials"

const REFERENCE_USER_TIMEOUT_SECONDS = 120
const REFERENCE_AGENT_TIMEOUT_SECONDS = 300

type QueueTimeout = {
  inboxTeamId: string
  userTimeoutSeconds: number | null
  agentTimeoutSeconds: number | null
}

export function resolveAttentionTimeoutSeconds(input: {
  queues: readonly QueueTimeout[]
  assignedUserId: string | null
  assignedInboxTeamId: string | null
  humanAttentionQueueTeamId: string | null
  lastMessageSenderType: SenderType | null | undefined
}): number | null {
  const inboxTeamId = input.assignedUserId
    ? input.humanAttentionQueueTeamId
    : input.assignedInboxTeamId
  if (!inboxTeamId) {
    return null
  }

  const queue = input.queues.find(
    (candidate) => candidate.inboxTeamId === inboxTeamId,
  )
  if (!queue) {
    return null
  }

  switch (input.lastMessageSenderType) {
    case "contact":
      return queue.userTimeoutSeconds ?? REFERENCE_USER_TIMEOUT_SECONDS
    case "user":
      return queue.agentTimeoutSeconds ?? REFERENCE_AGENT_TIMEOUT_SECONDS
    default:
      // Bot, system, and API messages do not start an advisor inactivity cycle.
      return null
  }
}

export function isAttentionTimeoutReached(input: {
  timeoutSeconds: number | null
  lastMessageAt: Date | string | null | undefined
  nowMs: number
}): boolean {
  if (
    input.timeoutSeconds === null ||
    input.timeoutSeconds <= 0 ||
    !input.lastMessageAt
  ) {
    return false
  }

  return (
    input.nowMs - new Date(input.lastMessageAt).getTime() >=
    input.timeoutSeconds * 1000
  )
}
