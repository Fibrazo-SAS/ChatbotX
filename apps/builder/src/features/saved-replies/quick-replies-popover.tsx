"use client"

import { Button } from "@chatbotx.io/ui/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@chatbotx.io/ui/components/ui/popover"
import { useTranslations } from "next-intl"
import {
  type ReactElement,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { useSavedReplyStore } from "./provider/saved-reply-store-context"
import type { SavedReplyResource } from "./schema/resource"
import { withSlashPrefix } from "./schema/resource"
import { useSavedReplyInChat } from "./use-saved-reply-in-chat"

type SavedReplySlashPopoverProps = {
  inputValue: string
  onSelect: (text: string) => void
  children: ReactElement
}

export const QuickRepliesPopover = ({
  inputValue,
  onSelect,
  children,
}: SavedReplySlashPopoverProps) => {
  const t = useTranslations()
  const { requestUseInChat, confirmUseDialog } = useSavedReplyInChat()
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])
  const {
    savedReplies,
    isLoading: isLoadingSavedReplies,
    getAllSavedReplies,
  } = useSavedReplyStore((state) => state)

  const selectReply = useCallback(
    (reply: SavedReplyResource) => {
      // Picking a reply from the shortcut menu sends it straight to the
      // active conversation; the "/..." typed in the composer is cleared.
      requestUseInChat(reply, { confirm: false })
      onSelect("")
      setOpen(false)
      setActiveIndex(0)
    },
    [onSelect, requestUseInChat],
  )

  const normalizedContent = (inputValue ?? "").trimStart()
  const shouldShow = normalizedContent.startsWith("/")
  const keyword = shouldShow
    ? normalizedContent.slice(1).trim().toLowerCase()
    : ""

  const filteredSavedReplies = useMemo(() => {
    if (!keyword) {
      return savedReplies
    }

    return savedReplies.filter((reply) => {
      const shortcut = (reply.shortcut ?? "").toLowerCase()
      const text = reply.text.toLowerCase()
      return shortcut.includes(keyword) || text.includes(keyword)
    })
  }, [keyword, savedReplies])

  useEffect(() => {
    if (!shouldShow) {
      setOpen(false)
      setActiveIndex(0)
      return
    }

    setOpen(true)
    getAllSavedReplies()
  }, [shouldShow, getAllSavedReplies])

  useEffect(() => {
    if (filteredSavedReplies.length === 0) {
      setActiveIndex(0)
      return
    }

    if (activeIndex >= filteredSavedReplies.length) {
      setActiveIndex(0)
    }
  }, [activeIndex, filteredSavedReplies.length])

  useEffect(() => {
    if (!(open && shouldShow) || filteredSavedReplies.length === 0) {
      return
    }

    const activeOption = optionRefs.current.at(activeIndex)
    activeOption?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    })
  }, [activeIndex, filteredSavedReplies.length, open, shouldShow])

  const onKeyDownCapture = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (!(open && shouldShow)) {
        return
      }

      if (event.nativeEvent.isComposing || event.key === "Process") {
        return
      }

      if (filteredSavedReplies.length > 0) {
        if (event.key === "ArrowDown") {
          event.preventDefault()
          event.stopPropagation()
          setActiveIndex((prev) => (prev + 1) % filteredSavedReplies.length)
          return
        }

        if (event.key === "ArrowUp") {
          event.preventDefault()
          event.stopPropagation()
          setActiveIndex(
            (prev) =>
              (prev - 1 + filteredSavedReplies.length) %
              filteredSavedReplies.length,
          )
          return
        }

        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault()
          event.stopPropagation()
          selectReply(filteredSavedReplies[activeIndex])
          return
        }
      }

      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
      }
    },
    [activeIndex, filteredSavedReplies, selectReply, open, shouldShow],
  )

  return (
    <div onKeyDownCapture={onKeyDownCapture}>
      <Popover onOpenChange={setOpen} open={open && shouldShow}>
        <PopoverTrigger nativeButton={false} render={children} />
        <PopoverContent
          align="start"
          className="max-h-75 w-100 overflow-y-auto p-0"
          initialFocus={false}
          side="top"
        >
          {isLoadingSavedReplies ? (
            <div className="px-2 py-3 text-muted-foreground text-xs">
              {t("messages.loadingData")}
            </div>
          ) : null}

          {!isLoadingSavedReplies && filteredSavedReplies.length === 0 ? (
            <div className="px-2 py-3 text-muted-foreground text-xs">
              {t("messages.noDataAvailable")}
            </div>
          ) : null}

          {isLoadingSavedReplies
            ? null
            : filteredSavedReplies.map((reply, index) => (
                <Button
                  className={`flex h-auto w-full items-center justify-start gap-2.5 rounded-none border-b px-4 py-2.5 text-start ${
                    index === activeIndex ? "bg-accent" : "hover:bg-accent"
                  }`}
                  key={reply.id}
                  onClick={() => {
                    selectReply(reply)
                  }}
                  ref={(element) => {
                    optionRefs.current[index] = element
                  }}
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
                </Button>
              ))}
        </PopoverContent>
      </Popover>
      {confirmUseDialog}
    </div>
  )
}
