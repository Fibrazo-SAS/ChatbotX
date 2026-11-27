import { sql } from "drizzle-orm"
import {
  bigint,
  check,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import {
  type InactivityMarkerMode,
  inactivityMarkerModes,
} from "../partials/inactivity-marker"
import { bigintAsString, sharedColumns } from "../partials/shared"
import { workspaceModel } from "./workspace"

export const inactivityMarkerMode = pgEnum(
  "inactivityMarkerMode",
  inactivityMarkerModes.options as [
    InactivityMarkerMode,
    ...InactivityMarkerMode[],
  ],
)

export const inactivityMarkerModel = pgTable(
  "InactivityMarker",
  {
    ...sharedColumns,
    workspaceId: bigintAsString()
      .notNull()
      .references(() => workspaceModel.id, { onDelete: "cascade" }),
    countryCode: text().notNull(),
    mode: inactivityMarkerMode().notNull(),
    // Gray is a proposed configuration only; it has no effect on live cards.
    graySeconds: bigint({ mode: "number" }),
    greenSeconds: bigint({ mode: "number" }),
    yellowSeconds: bigint({ mode: "number" }),
    redSeconds: bigint({ mode: "number" }),
  },
  (table) => [
    uniqueIndex("InactivityMarker_workspace_country_key").on(
      table.workspaceId,
      table.countryCode,
    ),
    check(
      "InactivityMarker_country_check",
      sql`${table.countryCode} ~ '^[A-Z]{2}$'`,
    ),
    check(
      "InactivityMarker_seconds_check",
      sql`(${table.graySeconds} IS NULL OR ${table.graySeconds} BETWEEN 0 AND 9007199254740991)
        AND (${table.greenSeconds} IS NULL OR ${table.greenSeconds} BETWEEN 0 AND 9007199254740991)
        AND (${table.yellowSeconds} IS NULL OR ${table.yellowSeconds} BETWEEN 0 AND 9007199254740991)
        AND (${table.redSeconds} IS NULL OR ${table.redSeconds} BETWEEN 0 AND 9007199254740991)`,
    ),
    check(
      "InactivityMarker_enabled_thresholds_check",
      sql`${table.mode} = 'none' OR (${table.greenSeconds} IS NOT NULL AND ${table.yellowSeconds} IS NOT NULL AND ${table.redSeconds} IS NOT NULL)`,
    ),
    check(
      "InactivityMarker_red_yellow_check",
      sql`${table.redSeconds} > ${table.yellowSeconds}`,
    ),
  ],
)
