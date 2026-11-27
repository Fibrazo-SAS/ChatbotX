import { sql } from "drizzle-orm"
import {
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import {
  bigintAsString,
  sharedColumns,
  timestampConfig,
} from "../partials/shared"
import { userModel } from "./auth-user"
import { contactModel } from "./contact"
import { inboxTeamModel } from "./inbox-team"
import { workspaceModel } from "./workspace"

export const conversationModel = pgTable(
  "Conversation",
  {
    ...sharedColumns,
    botEnabled: boolean().default(true).notNull(),
    botResumeAt: timestamp(timestampConfig),
    // NULL preserves unclassified historical conversations; only an explicit
    // human handoff sets this to true.
    humanAttentionWaiting: boolean(),
    archivedAt: timestamp(timestampConfig),
    // When set in the future, the conversation is hidden from the inbox and
    // its summary counts; it returns to the assigned advisor's inbox once the
    // timestamp elapses. See the attention-menu postpone feature (#15939).
    postponedUntil: timestamp(timestampConfig),
    additionalAttributes: jsonb().$type<{
      [x: string]: unknown
    }>(),
    contactLastReadAt: timestamp(timestampConfig),
    agentLastReadAt: timestamp(timestampConfig),
    aiContextLastMessageId: bigintAsString(),
    lastActivityAt: timestamp(timestampConfig),
    followed: boolean().default(false).notNull(),
    assignedUserId: bigintAsString().references(() => userModel.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    assignedInboxTeamId: bigintAsString().references(() => inboxTeamModel.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    // Preserve the source queue after an advisor takes a human-attention chat.
    humanAttentionQueueTeamId: bigintAsString().references(
      () => inboxTeamModel.id,
      { onDelete: "set null", onUpdate: "cascade" },
    ),
    workspaceId: bigintAsString()
      .notNull()
      .references(() => workspaceModel.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    contactId: bigintAsString()
      .notNull()
      .references(() => contactModel.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    sourceId: text(),
    lastStep: text(),
    currentStep: text(),
    adminRepliedAt: timestamp(timestampConfig),
    contactRepliedAt: timestamp(timestampConfig),
  },
  (table) => [
    uniqueIndex("Conversation_contactId_sourceId_key")
      .on(table.contactId, table.sourceId)
      .where(sql`${table.sourceId} IS NOT NULL`),
    uniqueIndex("Conversation_contactId_dm_key")
      .on(table.contactId)
      .where(sql`${table.sourceId} IS NULL`),
    index("Conversation_aiContextLastMessageId_idx").on(
      table.aiContextLastMessageId,
    ),
    // Small partial index for the every-minute due-postpone scan.
    index("Conversation_postponedUntil_idx")
      .on(table.postponedUntil)
      .where(sql`${table.postponedUntil} IS NOT NULL`),
    index("Conversation_workspaceId_lastActivityAt_id_idx").using(
      "btree",
      table.workspaceId.asc().nullsLast(),
      table.lastActivityAt.desc().nullsLast(),
      table.id.desc(),
    ),
  ],
)
