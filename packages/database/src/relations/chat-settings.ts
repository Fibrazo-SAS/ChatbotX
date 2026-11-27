import { defineRelationsPart } from "drizzle-orm"
// biome-ignore lint/performance/noNamespaceImport: drizzle schema
import * as schema from "../schema"

export const chatSettingsRelations = defineRelationsPart(schema, (r) => ({
  chatSettingsModel: {
    workspace: r.one.workspaceModel({
      from: r.chatSettingsModel.workspaceId,
      to: r.workspaceModel.id,
    }),
  },
}))
