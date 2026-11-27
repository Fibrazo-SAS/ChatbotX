import { defineRelationsPart } from "drizzle-orm"
// biome-ignore lint/performance/noNamespaceImport: drizzle schema
import * as schema from "../schema"

export const attentionQueueRelations = defineRelationsPart(schema, (r) => ({
  attentionQueueModel: {
    workspace: r.one.workspaceModel({
      from: r.attentionQueueModel.workspaceId,
      to: r.workspaceModel.id,
    }),
    inboxTeam: r.one.inboxTeamModel({
      from: r.attentionQueueModel.inboxTeamId,
      to: r.inboxTeamModel.id,
    }),
    tag: r.one.tagModel({
      from: r.attentionQueueModel.tagId,
      to: r.tagModel.id,
    }),
    destinations: r.many.attentionQueueDestinationModel({
      from: r.attentionQueueModel.id,
      to: r.attentionQueueDestinationModel.sourceId,
    }),
  },
  attentionQueueDestinationModel: {
    source: r.one.attentionQueueModel({
      from: r.attentionQueueDestinationModel.sourceId,
      to: r.attentionQueueModel.id,
      alias: "source",
    }),
    destination: r.one.attentionQueueModel({
      from: r.attentionQueueDestinationModel.destinationId,
      to: r.attentionQueueModel.id,
      alias: "destination",
    }),
  },
}))
