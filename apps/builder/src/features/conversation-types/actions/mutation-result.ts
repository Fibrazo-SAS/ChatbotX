import {
  ConversationTypeException,
  type ConversationTypeFailure,
} from "@chatbotx.io/business"
import { revalidatePath } from "next/cache"

export type ConversationTypeActionResult =
  | { ok: true }
  | { ok: false; error: ConversationTypeFailure }

export async function completeConversationTypeMutation(
  workspaceId: string,
  mutate: () => Promise<unknown>,
): Promise<ConversationTypeActionResult> {
  try {
    await mutate()
  } catch (error) {
    if (error instanceof ConversationTypeException) {
      return { ok: false, error: error.reason }
    }
    throw error
  }
  revalidatePath(`/space/${workspaceId}/settings/chat`)
  return { ok: true }
}
