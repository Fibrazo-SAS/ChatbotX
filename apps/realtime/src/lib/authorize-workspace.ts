import ky from "ky"
import { env } from "../env"
import { logger } from "../logger"

/**
 * Asks the builder whether the authenticated user belongs to the workspace
 * room they are trying to join. Realtime has no database access, and the
 * one-time-token verification only proves who the user is, not which
 * workspaces they can read.
 *
 * Fails closed: a network problem denies the connection instead of granting
 * access to another workspace's events.
 */
export const isWorkspaceMember = async ({
  userId,
  workspaceId,
}: {
  userId: string
  workspaceId: string
}): Promise<boolean> => {
  try {
    const url = new URL("/api/realtime/authorize", env.NEXT_PUBLIC_BUILDER_URL)
    const result = await ky
      .post(url.toString(), {
        timeout: 5000,
        headers: {
          Authorization: `Bearer ${env.REALTIME_BROADCAST_SECRET}`,
        },
        json: { userId, workspaceId },
      })
      .json<{ allowed?: boolean }>()

    return result.allowed === true
  } catch (error) {
    logger.error(
      { err: error, workspaceId },
      "Failed to authorize realtime workspace room",
    )
    return false
  }
}
