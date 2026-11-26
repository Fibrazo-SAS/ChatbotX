import { conversationService } from "@chatbotx.io/business"
import { distributedLock } from "@chatbotx.io/redis"
import { logger } from "../../lib/logger"

const LOCK_TTL_SECONDS = 55

export async function scanPostponedConversations() {
  return await distributedLock.runExclusive({
    key: "schedule:scan-postponed-conversations",
    timeoutInSeconds: LOCK_TTL_SECONDS,
    fn: async () => {
      const result = await conversationService.endDuePostponements()

      if (result.processed > 0) {
        logger.info(
          result,
          "Postponed conversation scanner returned chats to inboxes",
        )
      }

      return result
    },
  })
}
