import { boolean, pgTable, uniqueIndex } from "drizzle-orm/pg-core"
import { bigintAsString, sharedColumns } from "../partials/shared"
import { workspaceModel } from "./workspace"

/**
 * Workspace-wide chat behavior settings. Only the inactivity marker
 * configuration is country-specific. Missing rows mean "current behavior":
 * no auto-assignment on reply, read on view, and no queue-count preference.
 */
export const chatSettingsModel = pgTable(
  "ChatSettings",
  {
    ...sharedColumns,
    workspaceId: bigintAsString()
      .notNull()
      .references(() => workspaceModel.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    prioritizeFewerQueues: boolean().notNull().default(false),
    assignReplyToAgent: boolean().notNull().default(false),
    readOnlyOnReply: boolean().notNull().default(false),
  },
  (table) => [
    uniqueIndex("ChatSettings_workspaceId_key").on(table.workspaceId),
  ],
)
