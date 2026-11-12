import { sql } from "drizzle-orm"
import { check, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core"
import type { CustomFieldType } from "../partials"
import { bigintAsString, sharedColumns } from "../partials/shared"
import { customFieldType } from "./custom-field"
import { folderModel } from "./folder"
import { workspaceModel } from "./workspace"

export const botFieldModel = pgTable(
  "BotField",
  {
    ...sharedColumns,
    // A global variable name is ALWAYS uppercase: it is a workspace-wide
    // identifier resolved by name, and uppercase keeps it impossible to
    // confuse with a system field (`first_name`, `email`, …) or with a contact
    // field, which are not uppercase-only.
    name: text().notNull(),
    type: customFieldType("type").$type<CustomFieldType>().notNull(),
    value: text(),
    description: text(),
    folderId: bigintAsString().references(() => folderModel.id, {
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
    uniqueIndex("BotField_workspaceId_type_name_key").using(
      "btree",
      table.workspaceId.asc().nullsLast(),
      table.type.asc().nullsLast(),
      table.name.asc().nullsLast(),
    ),
    // One name per workspace regardless of type, so `CONFIGURACION` cannot
    // exist twice as `shortText` and `json`. Cross-table uniqueness against
    // `CustomField` is enforced by the services (a cross-table constraint needs
    // a trigger, which is deliberately not added here).
    uniqueIndex("BotField_workspaceId_name_key").using(
      "btree",
      table.workspaceId.asc().nullsLast(),
      table.name.asc().nullsLast(),
    ),
    check(
      "BotField_name_uppercase_check",
      sql`${table.name} = upper(btrim(${table.name}))`,
    ),
  ],
)
