import type { Context, IncomingContact } from "@chatbotx.io/sdk"
import { rescue } from "../exception"
import { instagramBusinessClient } from "../lib/http-client"
import type { InstagramAuthValue, InstagramUserProfile } from "../schemas"

export const getUserProfile = ({
  ctx,
  psid,
}: {
  ctx: Context<InstagramAuthValue>
  psid: string
}): Promise<IncomingContact> => {
  const endpoint = `${ctx.auth.metadata.version}/${psid}`

  return rescue(endpoint, async () => {
    // Ticket #15869: el cliente ya no carga imagen, así que `profile_pic` ni se
    // pide ni se sube a storage.
    const queries = new URLSearchParams({
      fields: "id,name,username",
      access_token: ctx.auth.tokens.accessToken,
    })
    const response = await instagramBusinessClient.get<InstagramUserProfile>(
      `${ctx.auth.metadata.version}/${psid}?${queries.toString()}`,
    )

    return {
      sourceId: psid,
      firstName: response.name,
    } satisfies IncomingContact
  })
}
