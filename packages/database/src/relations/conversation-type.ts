import { defineRelationsPart } from "drizzle-orm"
// biome-ignore lint/performance/noNamespaceImport: drizzle schema
import * as schema from "../schema"

export const conversationTypeRelations = defineRelationsPart(schema, (r) => ({
  conversationTypeModel: {
    workspace: r.one.workspaceModel({
      from: r.conversationTypeModel.workspaceId,
      to: r.workspaceModel.id,
    }),
    queues: r.many.conversationTypeQueueModel({
      from: r.conversationTypeModel.id,
      to: r.conversationTypeQueueModel.conversationTypeId,
    }),
  },
  conversationTypeQueueModel: {
    conversationType: r.one.conversationTypeModel({
      from: [
        r.conversationTypeQueueModel.conversationTypeId,
        r.conversationTypeQueueModel.workspaceId,
      ],
      to: [r.conversationTypeModel.id, r.conversationTypeModel.workspaceId],
    }),
    attentionQueue: r.one.attentionQueueModel({
      from: [
        r.conversationTypeQueueModel.attentionQueueId,
        r.conversationTypeQueueModel.workspaceId,
      ],
      to: [r.attentionQueueModel.id, r.attentionQueueModel.workspaceId],
    }),
  },
}))
