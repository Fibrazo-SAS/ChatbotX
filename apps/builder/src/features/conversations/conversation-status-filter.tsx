"use client"

import { Button } from "@chatbotx.io/ui/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@chatbotx.io/ui/components/ui/popover"
import { cn } from "@chatbotx.io/ui/lib/utils"
import { CheckIcon, TagsIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { useFormContext, useWatch } from "react-hook-form"
import type { ConversationFilters } from "../chat/store/chat-store"
import { inboxStatusTagLabelKey, inboxStatusTags } from "./utils/inbox-labels"

// Ticket #15860 replaced the old popover with a fixed filter menu, which left
// the status tags (archived / follow-up / blocked / no agent reply) without a UI
// entry. The Figma reference (A-02) does not include them yet, so they stay in
// this secondary menu styled to match the main filter card.
const MENU_CARD =
  "w-[288px] rounded-xl border border-[#d9e3de] bg-white p-2 shadow-[0_8px_24px_rgba(0,0,0,0.14)]"
const OPTION_ROW =
  "h-11 w-full justify-between rounded-lg px-3 text-start font-medium text-[#09090b] text-sm hover:bg-[#f6f8f7]"
const OPTION_ROW_SELECTED = "bg-[#f3f7f5] hover:bg-[#f3f7f5]"
const TRIGGER_ACTIVE =
  "border-[#2a8c65] bg-[#e3f1ea] text-[#2a8c65] hover:bg-[#e3f1ea] hover:text-[#2a8c65]"
const TRIGGER_BADGE =
  "absolute -end-2 -top-2 size-[18px] justify-center rounded-[9px] bg-[#2a8c65] p-0 font-semibold text-[11px] text-white hover:bg-[#2a8c65]"

export function ConversationStatusFilter() {
  const t = useTranslations()
  const inboxT = useTranslations("conversationInbox")
  const { control, setValue } = useFormContext<ConversationFilters>()
  const watchedTags = useWatch({ control, name: "tags" })
  const tags = watchedTags ?? []
  const activeCount = tags.filter((tag) => tag !== "unread").length

  const toggleTag = (tag: (typeof inboxStatusTags)[number]) => {
    setValue(
      "tags",
      tags.includes(tag)
        ? tags.filter((currentTag) => currentTag !== tag)
        : [...tags, tag],
    )
  }

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            aria-label={inboxT("moreFilters")}
            className={cn(
              "relative size-11 rounded-xl p-0",
              activeCount > 0 && TRIGGER_ACTIVE,
            )}
            size="sm"
            variant="outline"
          >
            <TagsIcon className="size-5" />
            {activeCount > 0 && (
              <span className={TRIGGER_BADGE}>{activeCount}</span>
            )}
          </Button>
        }
      />
      <PopoverContent align="end" className={MENU_CARD} sideOffset={6}>
        <fieldset
          aria-label={inboxT("statusFilters")}
          className="flex flex-col gap-0.5"
        >
          {inboxStatusTags.map((tag) => {
            const selected = tags.includes(tag)
            return (
              <Button
                aria-checked={selected}
                className={cn(OPTION_ROW, selected && OPTION_ROW_SELECTED)}
                key={tag}
                onClick={() => toggleTag(tag)}
                role="checkbox"
                type="button"
                variant="ghost"
              >
                <span className="flex items-center gap-3">
                  <span
                    className={cn(
                      "flex size-[18px] shrink-0 items-center justify-center rounded-[4px] border-[1.5px]",
                      selected
                        ? "border-[#2a8c65] bg-[#2a8c65]"
                        : "border-[#a1a1a8] bg-white",
                    )}
                  >
                    {selected && <CheckIcon className="size-3 text-white" />}
                  </span>
                  {t(inboxStatusTagLabelKey[tag])}
                </span>
              </Button>
            )
          })}
        </fieldset>
      </PopoverContent>
    </Popover>
  )
}
