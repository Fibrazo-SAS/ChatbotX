import { sql } from "drizzle-orm"
import {
  check,
  foreignKey,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import {
  type ConversationTypeQueueMode,
  conversationTypeQueueModes,
} from "../partials/conversation-type"
import { bigintAsString, sharedColumns } from "../partials/shared"
import { attentionQueueModel } from "./attention-queue"
import { workspaceModel } from "./workspace"

export const conversationTypeQueueMode = pgEnum(
  "conversationTypeQueueMode",
  conversationTypeQueueModes.options as [
    ConversationTypeQueueMode,
    ...ConversationTypeQueueMode[],
  ],
)

export const conversationTypeModel = pgTable(
  "ConversationType",
  {
    ...sharedColumns,
    workspaceId: bigintAsString()
      .notNull()
      .references(() => workspaceModel.id, { onDelete: "cascade" }),
    typeId: text().notNull(),
    name: text().notNull(),
    segment: text().notNull().default("none"),
    condition: jsonb().$type<null>(),
    queueMode: conversationTypeQueueMode().notNull().default("all"),
  },
  (table) => [
    uniqueIndex("ConversationType_workspaceId_typeId_key").on(
      table.workspaceId,
      table.typeId,
    ),
    uniqueIndex("ConversationType_id_workspaceId_key").on(
      table.id,
      table.workspaceId,
    ),
    check(
      "ConversationType_identity_check",
      sql`length(trim(${table.typeId})) > 0 AND ${table.typeId} = trim(${table.typeId}) AND length(trim(${table.name})) > 0`,
    ),
    check(
      "ConversationType_segment_check",
      sql`${table.segment} IN ('none', 'residentialCustomers', 'businesses')`,
    ),
    check("ConversationType_condition_check", sql`${table.condition} IS NULL`),
  ],
)

export const conversationTypeQueueModel = pgTable(
  "ConversationTypeQueue",
  {
    ...sharedColumns,
    workspaceId: bigintAsString().notNull(),
    conversationTypeId: bigintAsString().notNull(),
    attentionQueueId: bigintAsString().notNull(),
  },
  (table) => [
    uniqueIndex("ConversationTypeQueue_type_queue_key").on(
      table.conversationTypeId,
      table.attentionQueueId,
    ),
    index("ConversationTypeQueue_attentionQueueId_idx").on(
      table.attentionQueueId,
    ),
    foreignKey({
      name: "ConversationTypeQueue_type_workspace_fkey",
      columns: [table.conversationTypeId, table.workspaceId],
      foreignColumns: [
        conversationTypeModel.id,
        conversationTypeModel.workspaceId,
      ],
    }).onDelete("cascade"),
    // Resolve type restrictions before deleting a referenced queue. Never
    // cascade to types or turn an emptied specific restriction into "all".
    foreignKey({
      name: "ConversationTypeQueue_queue_workspace_fkey",
      columns: [table.attentionQueueId, table.workspaceId],
      foreignColumns: [attentionQueueModel.id, attentionQueueModel.workspaceId],
    }).onDelete("no action"),
  ],
)
