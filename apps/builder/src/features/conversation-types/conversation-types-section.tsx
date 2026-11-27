import { ConversationTypesClient } from "./conversation-types-client"
import { listConversationTypes } from "./queries"

/** Mount after queue prioritization and before direct-assignment settings. */
export async function ConversationTypesSection({
  workspaceId,
}: {
  workspaceId: string
}) {
  const { types, queues } = await listConversationTypes({ workspaceId })
  return (
    <ConversationTypesClient
      queues={queues}
      types={types}
      workspaceId={workspaceId}
    />
  )
}
