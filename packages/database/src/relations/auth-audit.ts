import { defineRelationsPart } from "drizzle-orm"
// biome-ignore lint/performance/noNamespaceImport: drizzle schema
import * as schema from "../schema"

// Query-only relation. No database FK: a deleted user cannot rewrite history.
export const authAuditLogRelations = defineRelationsPart(schema, (r) => ({
  authAuditLogModel: {
    user: r.one.userModel({
      from: r.authAuditLogModel.userId,
      to: r.userModel.id,
    }),
  },
}))
