import type { Context, IncomingContact } from "@chatbotx.io/sdk"
import { rescue } from "../exception"
import { createTelegramClient } from "../lib/http-client"
import type {
  TelegramApiResponse,
  TelegramAuthValue,
  TelegramChat,
} from "../schema"

export const getUserProfile = ({
  ctx,
  psid,
}: {
  ctx: Context<TelegramAuthValue>
  psid: string
}): Promise<IncomingContact> =>
  rescue("getChat", async () => {
    const client = createTelegramClient(ctx.auth.secretText)
    const response = await client.get<TelegramApiResponse<TelegramChat>>(
      "getChat",
      { searchParams: { chat_id: String(psid) } },
    )
    const chat = response.result

    // Ticket #15869: el cliente ya no carga imagen — no se consulta
    // `getUserProfilePhotos` ni se resuelve el archivo de la foto.
    return {
      sourceId: String(psid),
      firstName: chat.first_name,
      lastName: chat.last_name,
    } satisfies IncomingContact
  })
