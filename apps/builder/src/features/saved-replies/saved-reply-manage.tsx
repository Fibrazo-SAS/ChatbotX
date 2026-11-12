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
  ZapIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"
import { useEffect, useState } from "react"
import { useSavedReplyStore } from "./provider/saved-reply-store-context"
import type { SavedReplyResource } from "./schema/resource"
import { withSlashPrefix } from "./schema/resource"

/**
 * Composer palette: selecting a reply fills the draft; only submit sends it.
 */
const SavedReplyManage = ({
  onStageReply,
}: {
  onStageReply: (reply: SavedReplyResource) => void
}) => {
  const t = useTranslations()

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
    onStageReply(item)
    setOpen(false)
  }

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        render={
          <Button
            aria-label={t("quickReplies.title")}
            className="size-8 rounded-md bg-emerald-50 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-800"
            title={t("quickReplies.title")}
            type="button"
            variant="ghost"
          >
            <MessageSquareMoreIcon aria-hidden="true" className="size-4" />
          </Button>
        }
      />
      <PopoverContent
        align="end"
        className="w-[30rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border bg-popover p-0 shadow-xl"
      >
        <div className="flex items-center gap-1.5 border-b bg-muted/40 px-4 py-2.5 font-semibold text-sm">
          <ZapIcon aria-hidden="true" className="size-4 text-emerald-600" />
          {t("quickReplies.title")}
        </div>

        <div className="max-h-60 overflow-y-auto">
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
                  className="flex h-auto w-full flex-col items-stretch gap-1 rounded-none border-s-4 border-s-transparent border-b px-4 py-2.5 text-start last:border-b-0 hover:border-s-emerald-600 hover:bg-emerald-50/80 dark:hover:bg-emerald-950/30"
                  key={reply.id}
                  onClick={() => onSelectSavedReply(reply)}
                  type="button"
                  variant="ghost"
                >
                  <span className="flex w-full items-center gap-2 text-sm">
                    <ZapIcon
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                    <span className="min-w-0 flex-1 truncate font-semibold">
                      {reply.name?.trim() || reply.text.slice(0, 40)}
                    </span>
                    <span className="shrink-0 rounded bg-muted px-2 py-0.5 font-mono text-muted-foreground text-xs">
                      {withSlashPrefix(reply.shortcut) ??
                        t("quickReplies.noShortcut")}
                    </span>
                    {reply.imageUrl ? (
                      <ImageIcon
                        aria-hidden="true"
                        className="size-4 shrink-0 text-muted-foreground"
                      />
                    ) : null}
                  </span>
                  <span className="w-full truncate ps-6 text-muted-foreground text-xs">
                    {reply.text}
                  </span>
                </Button>
              ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export default SavedReplyManage
