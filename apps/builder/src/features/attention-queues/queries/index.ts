import "server-only"

import { attentionQueueService, tagService } from "@chatbotx.io/business"
import { assertWorkspaceSuperAdmin } from "@/lib/auth/assert-workspace-super-admin"
import { attentionQueueQueryRequest } from "../schema/action"

export async function listAttentionQueueTags(input: { workspaceId: string }) {
  const { workspaceId } = attentionQueueQueryRequest.parse(input)
  await assertWorkspaceSuperAdmin(workspaceId)
  return await tagService.listOptions({ workspaceId })
}

export async function listAttentionQueues(input: { workspaceId: string }) {
  const { workspaceId } = attentionQueueQueryRequest.parse(input)
  await assertWorkspaceSuperAdmin(workspaceId)
  const queues = await attentionQueueService.list({ workspaceId })
  return queues.map((queue) => ({
    id: queue.id,
    queueId: queue.queueId,
    inboxTeamId: queue.inboxTeamId,
    name: queue.name,
    useDefaults: queue.useDefaults,
    slots: queue.slots,
    averageSessionMinutes: queue.averageSessionMinutes,
    sessionTimeoutMinutes: queue.sessionTimeoutMinutes,
    userTimeoutSeconds: queue.userTimeoutSeconds,
    agentTimeoutSeconds: queue.agentTimeoutSeconds,
    skillLevel: queue.skillLevel,
    tagId: queue.tagId,
    transferMode: queue.transferMode,
    destinationIds: queue.destinations.map(
      (destination) => destination.destinationId,
    ),
  }))
}
