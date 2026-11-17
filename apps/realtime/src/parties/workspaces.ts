import type * as Party from "partykit/server"
import { env } from "../env"
import { getAuthSession } from "../lib/auth"
import { isWorkspaceMember } from "../lib/authorize-workspace"
import { verifyBroadcastRequest } from "../lib/realtime-auth"

// `/parties/workspaces/<roomId>` — same segment read `verifyBroadcastRequest`
// uses for the publisher token audience.
const PARTY_PATH_ROOM_INDEX = 2

const getRoomIdFromUrl = (url: string): string | undefined => {
  const segments = new URL(url).pathname.split("/").filter(Boolean)
  return segments[PARTY_PATH_ROOM_INDEX]
}

export default class WorkspaceParty implements Party.Server {
  // biome-ignore lint/style/noParameterProperties: wip
  constructor(readonly room: Party.Room) {}

  onConnect(
    connection: Party.Connection,
    { request }: Party.ConnectionContext,
  ) {
    const userId = request.headers.get("X-User-ID")
    if (!userId) {
      return connection.close(1008, "Unauthorized")
    }
  }

  async onRequest(req: Party.Request) {
    const payload = await req.json()
    this.room.broadcast(JSON.stringify(payload))

    return new Response("ok", { status: 200 })
  }

  static async onBeforeRequest(
    req: Party.Request,
    // lobby: Party.Lobby,
    // ctx: Party.ExecutionContext
  ) {
    const error = await verifyBroadcastRequest(
      req,
      "workspace",
      env.REALTIME_BROADCAST_SECRET,
    )
    return error ?? req
  }

  static async onBeforeConnect(
    req: Party.Request,
    // lobby: Party.Lobby,
    // ctx: Party.ExecutionContext
  ) {
    const session = await getAuthSession(req)

    // A valid session proves who the user is, not which workspace rooms they
    // may read. Without this check any signed-in user could subscribe to
    // another workspace's messages and contact events.
    const workspaceId = getRoomIdFromUrl(req.url)
    if (!workspaceId) {
      return new Response("Bad Request", { status: 400 })
    }

    const member = await isWorkspaceMember({
      userId: session.user.id,
      workspaceId,
    })
    if (!member) {
      return new Response("Forbidden", { status: 403 })
    }

    req.headers.set("X-User-ID", session.user.id)

    return req
  }
}
