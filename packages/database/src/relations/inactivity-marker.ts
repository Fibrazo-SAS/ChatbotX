import { defineRelationsPart } from "drizzle-orm"
// biome-ignore lint/performance/noNamespaceImport: drizzle schema
import * as schema from "../schema"

export const inactivityMarkerRelations = defineRelationsPart(schema, (r) => ({
  inactivityMarkerModel: {
    workspace: r.one.workspaceModel({
      from: r.inactivityMarkerModel.workspaceId,
      to: r.workspaceModel.id,
    }),
  },
}))
