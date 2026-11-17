import type { Context, IncomingContact } from "@chatbotx.io/sdk"
import { API_URL } from "../constants"
import { rescue } from "../exception"
import { instagramGraphClient } from "../lib/http-client"
import type { InstagramAuthValue, InstagramUserProfile } from "../schemas"

export const getUserProfile = ({
  ctx,
  psid,
}: {
  ctx: Context<InstagramAuthValue>
  psid: string
}): Promise<IncomingContact> => {
  const endpoint = `${API_URL}/${ctx.auth.metadata.version}/${psid}`

  return rescue(endpoint, async () => {
    // Ticket #15869: el cliente ya no carga imagen, así que `profile_pic` ni se
    // pide ni se sube a storage. Sin ese campo tampoco hace falta el reintento
    // que Graph obligaba para nodos donde `profile_pic` no existe.
    const queries = new URLSearchParams({
      fields: "name,username",
      access_token: ctx.auth.tokens.accessToken,
    })
    const response = await instagramGraphClient.get<InstagramUserProfile>(
      `${ctx.auth.metadata.version}/${psid}?${queries.toString()}`,
    )

    return {
      sourceId: psid,
      firstName: response.name,
    } satisfies IncomingContact
  })
}
