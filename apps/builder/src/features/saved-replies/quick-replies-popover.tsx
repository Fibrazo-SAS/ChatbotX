"use client"

import { Button } from "@chatbotx.io/ui/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@chatbotx.io/ui/components/ui/popover"
import { CornerDownLeftIcon, SparklesIcon, ZapIcon } from "lucide-react"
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

const LEADING_SLASHES_RE = /^\/+/

type SavedReplySlashPopoverProps = {
  inputValue: string
  onSelect: (reply: SavedReplyResource) => void
  onManage: () => void
  children: ReactElement
}

export const QuickRepliesPopover = ({
  inputValue,
  onSelect,
  onManage,
  children,
}: SavedReplySlashPopoverProps) => {
  const t = useTranslations()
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
      onSelect(reply)
      setOpen(false)
      setActiveIndex(0)
    },
    [onSelect],
  )

  const normalizedContent = inputValue ?? ""
  const shouldShow =
    normalizedContent.startsWith("/") && !normalizedContent.includes("\n")
  const keyword = shouldShow
    ? normalizedContent.slice(1).trim().toLowerCase()
    : ""

  const filteredSavedReplies = useMemo(() => {
    if (!keyword) {
      return savedReplies
    }

    return savedReplies.filter((reply) => {
      const shortcut = (reply.shortcut ?? "")
        .trim()
        .replace(LEADING_SLASHES_RE, "")
        .toLowerCase()
      return shortcut.startsWith(keyword)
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

        if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey) {
          event.preventDefault()
          event.stopPropagation()
          selectReply(filteredSavedReplies[activeIndex])
          return
        }
      }

      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault()
        event.stopPropagation()
        return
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
          className="w-[30rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border bg-popover p-0 shadow-xl"
          initialFocus={false}
          side="top"
        >
          <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-4 py-2.5 text-sm">
            <span className="flex items-center gap-1.5 font-semibold">
              <ZapIcon aria-hidden="true" className="size-4 text-emerald-600" />
              {t("quickReplies.title")}
            </span>
            <span className="text-muted-foreground text-xs" role="status">
              {t("quickReplies.resultsCount", {
                count: filteredSavedReplies.length,
                total: savedReplies.length,
              })}
            </span>
          </div>

          <div className="max-h-60 overflow-y-auto">
            {isLoadingSavedReplies ? (
              <div className="px-4 py-3 text-muted-foreground text-xs">
                {t("messages.loadingData")}
              </div>
            ) : null}

            {!isLoadingSavedReplies && filteredSavedReplies.length === 0 ? (
              <div className="px-4 py-3 text-muted-foreground text-xs">
                {t("messages.noDataAvailable")}
              </div>
            ) : null}

            {isLoadingSavedReplies
              ? null
              : filteredSavedReplies.map((reply, index) => (
                  <Button
                    className={`flex h-auto w-full flex-col items-stretch gap-1 rounded-none border-s-4 border-b px-4 py-2.5 text-start last:border-b-0 ${
                      index === activeIndex
                        ? "border-s-emerald-600 bg-emerald-50/80 hover:bg-emerald-50/80 dark:bg-emerald-950/30"
                        : "border-s-transparent hover:bg-muted/60"
                    }`}
                    key={reply.id}
                    onClick={() => selectReply(reply)}
                    onMouseEnter={() => setActiveIndex(index)}
                    ref={(element) => {
                      optionRefs.current[index] = element
                    }}
                    type="button"
                    variant="ghost"
                  >
                    <span className="flex w-full items-center gap-2 text-sm">
                      <ZapIcon
                        aria-hidden="true"
                        className={`size-4 shrink-0 ${
                          index === activeIndex
                            ? "text-emerald-700"
                            : "text-muted-foreground"
                        }`}
                      />
                      <span className="min-w-0 flex-1 truncate font-semibold">
                        {reply.name?.trim() || reply.text.slice(0, 40)}
                      </span>
                      {index === activeIndex ? (
                        <CornerDownLeftIcon
                          aria-hidden="true"
                          className="size-4 shrink-0 text-muted-foreground"
                        />
                      ) : null}
                      <span className="shrink-0 rounded bg-muted px-2 py-0.5 font-mono text-muted-foreground text-xs">
                        {withSlashPrefix(reply.shortcut) ??
                          t("quickReplies.noShortcut")}
                      </span>
                    </span>
                    <span className="w-full truncate ps-6 text-muted-foreground text-xs">
                      {reply.text}
                    </span>
                  </Button>
                ))}
          </div>
          <div className="flex items-center justify-between gap-3 border-t bg-muted/30 px-4 py-2.5">
            <span
              aria-hidden="true"
              className="flex items-center gap-3 text-muted-foreground text-xs"
            >
              <span>{t("quickReplies.keyboardNavigate")}</span>
              <span>{t("quickReplies.keyboardInsert")}</span>
              <span>{t("quickReplies.keyboardClose")}</span>
            </span>
            <Button
              className="h-auto shrink-0 gap-1 px-0 py-0 font-semibold text-emerald-700 text-sm hover:bg-transparent hover:text-emerald-800 hover:underline"
              onClick={() => {
                setOpen(false)
                onManage()
              }}
              type="button"
              variant="ghost"
            >
              <SparklesIcon aria-hidden="true" className="size-4" />
              {t("quickReplies.manageReplies")}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
