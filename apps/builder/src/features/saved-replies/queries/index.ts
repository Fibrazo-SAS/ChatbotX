import { savedReplyService } from "@chatbotx.io/business"
import { uploader } from "@chatbotx.io/filesystem"
import type { ListSavedReplyResponse } from "../schema/mutation"
import type { SavedReplyResource } from "../schema/resource"

export async function listSavedReplies(input: {
  workspaceId: string
  userId?: string
}): Promise<ListSavedReplyResponse> {
  const rows = await savedReplyService.list(input)

  const data: SavedReplyResource[] = await Promise.all(
    rows.map(
      async (row): Promise<SavedReplyResource> => ({
        ...row,
        imageUrl: row.imagePath
          ? await uploader.getPresignedDownload(row.imagePath)
          : null,
        createdByName: row.createdBy?.name ?? null,
        updatedByName: row.updatedBy?.name ?? null,
        inboxTeamName: row.inboxTeam?.name ?? null,
      }),
    ),
  )

  return { data }
}
