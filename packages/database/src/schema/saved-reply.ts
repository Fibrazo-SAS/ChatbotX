import { sql } from "drizzle-orm"
import { jsonb, pgEnum, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core"
import { type SavedReplyScope, savedReplyScopes } from "../partials/saved-reply"
import { bigintAsString, sharedColumns } from "../partials/shared"
import { userModel } from "./auth-user"
import { inboxTeamModel } from "./inbox-team"
import { workspaceModel } from "./workspace"

export const savedReplyScope = pgEnum(
  "savedReplyScope",
  savedReplyScopes.options as [SavedReplyScope, ...SavedReplyScope[]],
)

export const savedReplyModel = pgTable(
  "SavedReply",
  {
    ...sharedColumns,
    // NULL means a reply created before personal/team scopes existed.
    scope: savedReplyScope(),
    // Required for team replies; NULL for personal and legacy replies. A team
    // reply is visible only to members of this inbox team.
    inboxTeamId: bigintAsString().references(() => inboxTeamModel.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    name: text(),
    // Optional: the table renders "Sin atajo" when absent.
    shortcut: text(),
    text: text().notNull(),
    textDocument: jsonb().$type<Record<string, unknown>>(),
    // S3 object key of the optional image; resolved to a presigned URL at read time.
    imagePath: text(),
    // Optional caption shown under the image; only meaningful with an image.
    secondText: text(),
    createdById: bigintAsString().references(() => userModel.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    updatedById: bigintAsString().references(() => userModel.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    workspaceId: bigintAsString()
      .notNull()
      .references(() => workspaceModel.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
  },
  (table) => [
    uniqueIndex("SavedReply_workspaceId_shortcut_normalized_key").on(
      table.workspaceId,
      sql`nullif(lower(btrim(ltrim(btrim(${table.shortcut}), '/'))), '')`,
    ),
  ],
)
