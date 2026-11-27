import { z } from "zod"

export const attentionQueueTransferModes = z.enum(["all", "none", "specific"])
export type AttentionQueueTransferMode = z.infer<
  typeof attentionQueueTransferModes
>
