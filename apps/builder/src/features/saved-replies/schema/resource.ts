import {
  createSelectSchema,
  savedReplyModel,
} from "@chatbotx.io/database/schema"
import { z } from "zod"

export const savedReplyResource = createSelectSchema(savedReplyModel, {
  id: z.string(),
  workspaceId: z.string(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
  inboxTeamId: z.string().nullable(),
}).extend({
  /** Presigned URL resolved from `imagePath` at read time; null when no image. */
  imageUrl: z.string().url().nullable(),
  createdByName: z.string().nullable(),
  updatedByName: z.string().nullable(),
  /** Inbox team name for team replies; null otherwise. */
  inboxTeamName: z.string().nullable(),
})
export type SavedReplyResource = z.infer<typeof savedReplyResource>

const LEADING_SLASHES_RE = /^\/+/

/**
 * Shortcut rendered with its leading "/", normalizing any extra "/" the user
 * typed (a stored shortcut is expected to have none).
 */
export const withSlashPrefix = (shortcut?: string | null): string | null =>
  shortcut ? `/${shortcut.replace(LEADING_SLASHES_RE, "")}` : null
