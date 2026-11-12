import { z } from "zod"

export const savedReplyScopes = z.enum(["mine", "team"])
export type SavedReplyScope = z.infer<typeof savedReplyScopes>
