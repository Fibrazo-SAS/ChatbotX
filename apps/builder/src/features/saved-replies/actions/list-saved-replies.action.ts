"use server"

import { workspaceIdrequestParams } from "@/features/common/schema"
import { workspaceActionClient } from "@/lib/safe-action"
import { listSavedReplies } from "../queries"

export const listSavedRepliesAction = workspaceActionClient
  .bindArgsSchemas(workspaceIdrequestParams)
  .action(
    async ({ bindArgsParsedInputs: [workspaceId], ctx: { user } }) =>
      await listSavedReplies({ workspaceId, userId: user.id }),
  )
