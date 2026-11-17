import { sql } from "drizzle-orm"
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"
import {
  bigintAsString,
  sharedColumns,
  timestampConfig,
} from "../partials/shared"
import { userModel } from "./auth-user"
import { contactModel } from "./contact"
import { conversationModel } from "./conversation"
import { workspaceModel } from "./workspace"

export const conversationSysbrazoIdentificationIntentModel = pgTable(
  "ConversationSysbrazoIdentificationIntent",
  {
    ...sharedColumns,
    workspaceId: bigintAsString()
      .notNull()
      .references(() => workspaceModel.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    conversationId: bigintAsString()
      .notNull()
      .references(() => conversationModel.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    intentVersion: uuid().notNull(),
  },
  (table) => [
    uniqueIndex("ConversationSysbrazoIntent_workspace_conversation_key").on(
      table.workspaceId,
      table.conversationId,
    ),
  ],
)

export const conversationSysbrazoClientContextModel = pgTable(
  "ConversationSysbrazoClientContext",
  {
    ...sharedColumns,
    workspaceId: bigintAsString()
      .notNull()
      .references(() => workspaceModel.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    conversationId: bigintAsString()
      .notNull()
      .references(() => conversationModel.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    sysbrazoClientId: text().notNull(),
    documentId: text().notNull(),
    identityVersion: uuid().notNull().defaultRandom(),
    activatedAt: timestamp(timestampConfig).notNull(),
    expiresAt: timestamp(timestampConfig).notNull(),
    // Snapshot captured when the document is confirmed. It belongs to the
    // conversation-scoped 24h Sysbrazo context, never to the contact globally:
    // a later conversation must identify its own client again.
    hasOpenTicket: boolean().notNull().default(false),
    hasMassiveIncident: boolean().notNull().default(false),
    openTicketCount: integer().notNull().default(0),
    openTicketDisplayIds: text()
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    ticketStatusVerified: boolean().notNull().default(false),
    ticketStatusCheckedAt: timestamp(timestampConfig),
  },
  (table) => [
    uniqueIndex(
      "ConversationSysbrazoClientContext_workspace_conversation_key",
    ).on(table.workspaceId, table.conversationId),
    index(
      "ConversationSysbrazoClientContext_workspace_conversation_expires_idx",
    ).on(table.workspaceId, table.conversationId, table.expiresAt),
    // Incident webhooks resolve every active conversation of a Sysbrazo client
    // across the workspace, so this lookup needs its own index instead of a
    // sequential scan over all contexts.
    index("ConversationSysbrazoClientContext_client_expires_idx").on(
      table.sysbrazoClientId,
      table.expiresAt,
    ),
  ],
)

export const sysbrazoClientMultimediaModel = pgTable(
  "SysbrazoClientMultimedia",
  {
    ...sharedColumns,
    workspaceId: bigintAsString()
      .notNull()
      .references(() => workspaceModel.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    sysbrazoClientId: text().notNull(),
    attachmentId: bigintAsString().notNull(),
    attachmentCreatedAt: timestamp(timestampConfig).notNull(),
    messageId: bigintAsString().notNull(),
    messageCreatedAt: timestamp(timestampConfig).notNull(),
    conversationId: bigintAsString()
      .notNull()
      .references(() => conversationModel.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    sourceContactId: bigintAsString()
      .notNull()
      .references(() => contactModel.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    documentIdSnapshot: text().notNull(),
    deletedAt: timestamp(timestampConfig),
    deletedBy: bigintAsString().references(() => userModel.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    purgeAt: timestamp(timestampConfig),
  },
  (table) => [
    uniqueIndex("SysbrazoClientMultimedia_attachment_key").on(
      table.workspaceId,
      table.attachmentId,
      table.attachmentCreatedAt,
    ),
    index("SysbrazoClientMultimedia_client_history_idx").on(
      table.workspaceId,
      table.sysbrazoClientId,
      table.deletedAt,
      table.createdAt,
    ),
    index("SysbrazoClientMultimedia_due_purge_idx")
      .on(table.purgeAt)
      .where(sql`"purgeAt" IS NOT NULL`),
  ],
)

export const sysbrazoClientMultimediaReadModel = pgTable(
  "SysbrazoClientMultimediaRead",
  {
    ...sharedColumns,
    workspaceId: bigintAsString()
      .notNull()
      .references(() => workspaceModel.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    multimediaId: bigintAsString()
      .notNull()
      .references(() => sysbrazoClientMultimediaModel.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    userId: bigintAsString()
      .notNull()
      .references(() => userModel.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    readAt: timestamp(timestampConfig).notNull(),
  },
  (table) => [
    uniqueIndex("SysbrazoClientMultimediaRead_multimedia_user_key").on(
      table.multimediaId,
      table.userId,
    ),
    index("SysbrazoClientMultimediaRead_workspace_user_idx").on(
      table.workspaceId,
      table.userId,
    ),
  ],
)
