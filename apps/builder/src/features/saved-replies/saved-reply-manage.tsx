"use client"

import { Button } from "@chatbotx.io/ui/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@chatbotx.io/ui/components/ui/popover"
import {
  Image as ImageIcon,
  Loader2Icon,
  MessageSquareMoreIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"
import { useEffect, useState } from "react"
import { useSavedReplyStore } from "./provider/saved-reply-store-context"
import type { SavedReplyResource } from "./schema/resource"
import { withSlashPrefix } from "./schema/resource"
import { useSavedReplyInChat } from "./use-saved-reply-in-chat"

/**
 * Compact send-only palette in the composer: pick a reply to send it to the
 * active conversation. Creation, editing and deletion live in the
 * "Respuestas rápidas" tab.
 */
const SavedReplyManage = () => {
  const t = useTranslations()
  const { requestUseInChat, confirmUseDialog } = useSavedReplyInChat()

  const [open, setOpen] = useState(false)
  const { savedReplies, isLoading, getAllSavedReplies } = useSavedReplyStore(
    (state) => state,
  )

  useEffect(() => {
    if (open) {
      getAllSavedReplies()
    }
  }, [open, getAllSavedReplies])

  const onSelectSavedReply = (item: SavedReplyResource) => {
    requestUseInChat(item, { confirm: false })
    setOpen(false)
  }

  return (
    <>
      <Popover onOpenChange={setOpen} open={open}>
        <PopoverTrigger
          render={
            <Button variant="ghost">
              <MessageSquareMoreIcon size={20} />
            </Button>
          }
        />
        <PopoverContent align="end" className="w-80 p-0">
          <p className="border-b px-4 py-2.5 font-semibold text-sm">
            {t("quickReplies.title")}
          </p>

          <div className="max-h-72 overflow-y-auto">
            {isLoading ? (
              <div className="flex items-center justify-center py-6">
                <Loader2Icon className="animate-spin" />
              </div>
            ) : null}

            {!isLoading && savedReplies.length === 0 ? (
              <p className="px-4 py-6 text-center text-muted-foreground text-xs">
                {t("messages.noDataAvailable")}
              </p>
            ) : null}

            {isLoading
              ? null
              : savedReplies.map((reply) => (
                  <Button
                    className="flex h-auto w-full items-center justify-start gap-2.5 rounded-none border-b px-4 py-2.5 text-start hover:bg-accent"
                    key={reply.id}
                    onClick={() => onSelectSavedReply(reply)}
                    type="button"
                    variant="ghost"
                  >
                    <span className="shrink-0 rounded bg-muted px-2 py-0.5 font-medium text-muted-foreground text-xs">
                      {withSlashPrefix(reply.shortcut) ??
                        t("quickReplies.noShortcut")}
                    </span>
                    <span className="wrap-break-word line-clamp-2 min-w-0 flex-1 whitespace-normal text-xs">
                      {reply.text}
                    </span>
                    {reply.imageUrl ? (
                      <ImageIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    ) : null}
                  </Button>
                ))}
          </div>
        </PopoverContent>
      </Popover>
      {confirmUseDialog}
    </>
  )
}

export default SavedReplyManage
