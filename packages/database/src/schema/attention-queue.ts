import { sql } from "drizzle-orm"
import {
  boolean,
  check,
  foreignKey,
  integer,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import {
  type AttentionQueueTransferMode,
  attentionQueueTransferModes,
} from "../partials/attention-queue"
import { bigintAsString, sharedColumns } from "../partials/shared"
import { inboxTeamModel } from "./inbox-team"
import { tagModel } from "./tag"
import { workspaceModel } from "./workspace"

export const attentionQueueTransferMode = pgEnum(
  "attentionQueueTransferMode",
  attentionQueueTransferModes.options as [
    AttentionQueueTransferMode,
    ...AttentionQueueTransferMode[],
  ],
)

export const attentionQueueModel = pgTable(
  "AttentionQueue",
  {
    ...sharedColumns,
    workspaceId: bigintAsString()
      .notNull()
      .references(() => workspaceModel.id, { onDelete: "cascade" }),
    inboxTeamId: bigintAsString().notNull(),
    queueId: text().notNull(),
    name: text().notNull(),
    useDefaults: boolean().notNull(),
    slots: integer(),
    averageSessionMinutes: integer(),
    sessionTimeoutMinutes: integer(),
    userTimeoutSeconds: integer(),
    agentTimeoutSeconds: integer(),
    skillLevel: integer(),
    tagId: bigintAsString().references(() => tagModel.id, {
      onDelete: "set null",
    }),
    transferMode: attentionQueueTransferMode().notNull(),
  },
  (table) => [
    uniqueIndex("AttentionQueue_workspaceId_queueId_key").on(
      table.workspaceId,
      table.queueId,
    ),
    uniqueIndex("AttentionQueue_inboxTeamId_key").on(table.inboxTeamId),
    uniqueIndex("AttentionQueue_id_workspaceId_key").on(
      table.id,
      table.workspaceId,
    ),
    foreignKey({
      name: "AttentionQueue_inboxTeamId_workspaceId_fkey",
      columns: [table.inboxTeamId, table.workspaceId],
      foreignColumns: [inboxTeamModel.id, inboxTeamModel.workspaceId],
    }),
    foreignKey({
      name: "AttentionQueue_tagId_workspaceId_fkey",
      columns: [table.tagId, table.workspaceId],
      foreignColumns: [tagModel.id, tagModel.workspaceId],
    }),
    check(
      "AttentionQueue_parameters_check",
      sql`(${table.useDefaults} AND ${table.slots} IS NULL AND ${table.averageSessionMinutes} IS NULL AND ${table.userTimeoutSeconds} IS NULL AND ${table.agentTimeoutSeconds} IS NULL AND ${table.skillLevel} IS NULL) OR (NOT ${table.useDefaults} AND ${table.slots} IS NOT NULL AND ${table.slots} >= 0 AND ${table.averageSessionMinutes} IS NOT NULL AND ${table.averageSessionMinutes} >= 0 AND ${table.userTimeoutSeconds} IS NOT NULL AND ${table.userTimeoutSeconds} >= 0 AND ${table.agentTimeoutSeconds} IS NOT NULL AND ${table.agentTimeoutSeconds} >= 0 AND ${table.skillLevel} IS NOT NULL AND ${table.skillLevel} >= 0)`,
    ),
    check(
      "AttentionQueue_sessionTimeoutMinutes_check",
      sql`(${table.useDefaults} AND ${table.sessionTimeoutMinutes} IS NULL) OR (NOT ${table.useDefaults} AND (${table.sessionTimeoutMinutes} IS NULL OR ${table.sessionTimeoutMinutes} >= 0))`,
    ),
  ],
)

export const attentionQueueDestinationModel = pgTable(
  "AttentionQueueDestination",
  {
    ...sharedColumns,
    workspaceId: bigintAsString().notNull(),
    sourceId: bigintAsString().notNull(),
    destinationId: bigintAsString().notNull(),
  },
  (table) => [
    uniqueIndex("AttentionQueueDestination_source_destination_key").on(
      table.sourceId,
      table.destinationId,
    ),
    foreignKey({
      name: "AttentionQueueDestination_source_workspace_fkey",
      columns: [table.sourceId, table.workspaceId],
      foreignColumns: [attentionQueueModel.id, attentionQueueModel.workspaceId],
    }).onDelete("cascade"),
    foreignKey({
      name: "AttentionQueueDestination_destination_workspace_fkey",
      columns: [table.destinationId, table.workspaceId],
      foreignColumns: [attentionQueueModel.id, attentionQueueModel.workspaceId],
    }).onDelete("cascade"),
    check(
      "AttentionQueueDestination_not_self_check",
      sql`${table.sourceId} <> ${table.destinationId}`,
    ),
  ],
)
