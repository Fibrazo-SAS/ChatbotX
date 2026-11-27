import "server-only"

import {
  attentionQueueService,
  conversationTypeService,
} from "@chatbotx.io/business"
import { conversationTypeSegments } from "@chatbotx.io/database/partials"
import { assertWorkspaceSuperAdmin } from "@/lib/auth/assert-workspace-super-admin"
import { conversationTypeQueryRequest } from "../schema/action"

export async function listConversationTypes(input: { workspaceId: string }) {
  const { workspaceId } = conversationTypeQueryRequest.parse(input)
  await assertWorkspaceSuperAdmin(workspaceId)
  const [types, queues] = await Promise.all([
    conversationTypeService.list({ workspaceId }),
    attentionQueueService.list({ workspaceId }),
  ])
  return {
    types: types.map((type) => ({
      id: type.id,
      typeId: type.typeId,
      name: type.name,
      segment: conversationTypeSegments.parse(type.segment),
      condition: type.condition,
      queueMode: type.queueMode,
      queueIds: type.queues.map((queue) => queue.attentionQueueId),
    })),
    queues: queues.map((queue) => ({
      id: queue.id,
      queueId: queue.queueId,
      name: queue.name,
    })),
  }
}
