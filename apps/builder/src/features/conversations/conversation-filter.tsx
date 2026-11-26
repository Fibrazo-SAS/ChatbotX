"use client"

import type { ChannelType } from "@chatbotx.io/database/partials"
import { contactFilterFields } from "@chatbotx.io/database/partials"
import { Button } from "@chatbotx.io/ui/components/ui/button"
import { Calendar } from "@chatbotx.io/ui/components/ui/calendar"
import { Input } from "@chatbotx.io/ui/components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@chatbotx.io/ui/components/ui/popover"
import { cn } from "@chatbotx.io/ui/lib/utils"
import type { LucideIcon } from "lucide-react"
import {
  BotIcon,
  CalendarDaysIcon,
  CheckIcon,
  ChevronLeftIcon,
  ClockIcon,
  FilterIcon,
  ListFilterIcon,
  MailIcon,
  MessageCircleIcon,
  MessagesSquareIcon,
  SearchIcon,
  TicketCheckIcon,
  TriangleAlertIcon,
  UserCheckIcon,
  UserRoundXIcon,
  UsersRoundIcon,
} from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { useMemo, useState } from "react"
import type { DateRange } from "react-day-picker"
import { useFormContext, useWatch } from "react-hook-form"
import type { ConversationFilters } from "../chat/store/chat-store"
import { useChatStore } from "../chat/store/chat-store-provider"
import { ContactFilterDialog } from "../contact-filter"
import { EMAIL_PHONE_RESTRICTED_FILTER_FIELDS } from "../contact-filter/lib/restricted-fields"
import { InboxIcon } from "../inboxes/components/inbox-icon"
import {
  useConfiguredInboxTypeOptions,
  useWhatsappInboxOptions,
} from "../inboxes/provider/inbox-hook"
import { useContactAssigneeOptions } from "../users/provider/user-hook"
import type { ConversationCreatedAtRange } from "./schema/query"
import { resolveDateFnsLocale } from "./utils/date-fns-locale"
import {
  inboxChannelLabelKey,
  inboxDateRangeLabelKey,
} from "./utils/inbox-labels"

const EXCLUDED_FILTER_FIELDS = [contactFilterFields.enum.currentChannel]

type FilterMenu =
  | "root"
  | "channels"
  | "assignees"
  | "bots"
  | "queues"
  | "whatsappLines"
  | "dates"
  | "customDate"

// Menu surface from the Figma reference (A-02 "Abre los filtros de la bandeja").
// The menu has no published design tokens, so these are the raw values from
// the file.
const MENU_CARD =
  "w-[288px] rounded-xl border border-[#d9e3de] bg-white p-2 shadow-[0_8px_24px_rgba(0,0,0,0.14)]"
const OPTION_ROW =
  "h-11 w-full justify-between rounded-lg px-3 text-start font-medium text-[#09090b] text-sm hover:bg-[#f6f8f7]"
const OPTION_ROW_SELECTED = "bg-[#d1fae5] hover:bg-[#d1fae5]"
const COUNT_PILL =
  "rounded-[10px] bg-[#f4f4f5] px-2 py-0.5 font-semibold text-[#525259] text-xs"
const COUNT_PILL_SELECTED = "bg-[#fff4d6] text-[#8a5900]"
const SUBMENU_TITLE = "truncate font-semibold text-[#09090b] text-sm"
const SEPARATOR = "mx-1 h-px bg-[#e6ecea]"
const TRIGGER_ACTIVE =
  "border-[#2a8c65] bg-[#e3f1ea] text-[#2a8c65] hover:bg-[#e3f1ea] hover:text-[#2a8c65]"
const TRIGGER_BADGE =
  "absolute -end-2 -top-2 size-[18px] justify-center rounded-[9px] bg-[#2a8c65] p-0 font-semibold text-[11px] text-white hover:bg-[#2a8c65]"
const CHECKBOX_BASE =
  "flex size-[18px] shrink-0 items-center justify-center rounded-[4px] border-[1.5px]"
const RADIO_BASE =
  "flex size-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px]"

export function ConversationFilter({
  canViewEmailAndPhone = true,
}: {
  canViewEmailAndPhone?: boolean
}) {
  const t = useTranslations("conversationInbox")
  const commonT = useTranslations()
  const locale = useLocale()
  const [menu, setMenu] = useState<FilterMenu>("root")
  const [open, setOpen] = useState(false)
  const [assigneeSearch, setAssigneeSearch] = useState("")
  const [customRange, setCustomRange] = useState<DateRange>()
  const { conversationSummary, filters } = useChatStore((state) => state)
  const { control, setValue } = useFormContext<ConversationFilters>()
  const watchedChannel = useWatch({ control, name: "channel" })
  const inboxOptions = useConfiguredInboxTypeOptions()
  const whatsappInboxOptions = useWhatsappInboxOptions()
  const assigneeOptions = useContactAssigneeOptions({ autoGroup: false })
  const excludedFilterFields = useMemo(
    () =>
      canViewEmailAndPhone
        ? EXCLUDED_FILTER_FIELDS
        : [...EXCLUDED_FILTER_FIELDS, ...EMAIL_PHONE_RESTRICTED_FILTER_FIELDS],
    [canViewEmailAndPhone],
  )

  const selectedChannels = filters.channels ?? []
  const activeFilterCount =
    Number(Boolean(filters.unreadOnly)) +
    Number(Boolean(filters.mineOnly)) +
    Number(Boolean(filters.unassignedOnly)) +
    Number(Boolean(filters.postponedOnly)) +
    Number(Boolean(filters.hasOpenSysbrazoTicket)) +
    Number(Boolean(filters.hasMassiveSysbrazoIncident)) +
    selectedChannels.length +
    Number(Boolean(filters.assigneeId)) +
    Number(Boolean(filters.queueId)) +
    Number(Boolean(filters.whatsappInboxId)) +
    Number(Boolean(filters.botCategory && filters.botCategory !== "all")) +
    Number(Boolean(filters.createdAtRange))
  const channelCountByValue = new Map(
    conversationSummary?.channels.map((entry) => [entry.channel, entry.count]),
  )
  const assigneeCountByValue = new Map<string, number>([
    ...(conversationSummary?.assigneeUsers ?? []).map(
      (entry): [string, number] => [`u_${entry.id}`, entry.count],
    ),
    ...(conversationSummary?.assigneeInboxTeams ?? []).map(
      (entry): [string, number] => [`t_${entry.id}`, entry.count],
    ),
  ])
  const visibleAssigneeOptions = assigneeOptions.filter((option) =>
    option.label
      .toLocaleLowerCase()
      .includes(assigneeSearch.toLocaleLowerCase()),
  )

  const resetMenu = () => {
    setMenu("root")
    setAssigneeSearch("")
  }
  const setDatePreset = (preset: ConversationCreatedAtRange["preset"]) => {
    if (preset === "custom") {
      setMenu("customDate")
      setCustomRange(
        filters.createdAtRange?.preset === "custom" &&
          filters.createdAtRange.from &&
          filters.createdAtRange.to
          ? {
              from: filters.createdAtRange.from,
              to: filters.createdAtRange.to,
            }
          : undefined,
      )
      return
    }

    setValue("createdAtRange", { preset })
    setMenu("root")
  }
  const toggleChannel = (channel: ChannelType) => {
    setValue(
      "channels",
      selectedChannels.includes(channel)
        ? selectedChannels.filter(
            (selectedChannel) => selectedChannel !== channel,
          )
        : [...selectedChannels, channel],
    )
  }

  return (
    <div className="flex items-center gap-1">
      <Popover
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen)
          if (!nextOpen) {
            resetMenu()
          }
        }}
        open={open}
      >
        <PopoverTrigger
          render={
            <Button
              aria-label={t("filter")}
              className={cn(
                "relative size-11 rounded-xl p-0",
                (open || activeFilterCount > 0) && TRIGGER_ACTIVE,
              )}
              size="sm"
              variant="outline"
            >
              <FilterIcon className="size-5" />
              {activeFilterCount > 0 && (
                <span className={TRIGGER_BADGE}>{activeFilterCount}</span>
              )}
            </Button>
          }
        />
        <PopoverContent align="end" className={MENU_CARD} sideOffset={6}>
          {menu === "root" && (
            <div className="flex flex-col gap-0.5">
              <DirectFilterButton
                count={conversationSummary?.direct.unread ?? 0}
                icon={MailIcon}
                label={t("unread")}
                onClick={() => setValue("unreadOnly", !filters.unreadOnly)}
                selected={Boolean(filters.unreadOnly)}
              />
              <DirectFilterButton
                count={conversationSummary?.direct.mine ?? 0}
                icon={UserCheckIcon}
                label={t("mine")}
                onClick={() => setValue("mineOnly", !filters.mineOnly)}
                selected={Boolean(filters.mineOnly)}
              />
              <DirectFilterButton
                count={conversationSummary?.direct.unassigned ?? 0}
                icon={UserRoundXIcon}
                label={t("unassigned")}
                onClick={() =>
                  setValue("unassignedOnly", !filters.unassignedOnly)
                }
                selected={Boolean(filters.unassignedOnly)}
              />
              <DirectFilterButton
                count={conversationSummary?.direct.postponed ?? 0}
                icon={ClockIcon}
                label={t("postponed")}
                onClick={() =>
                  setValue("postponedOnly", !filters.postponedOnly)
                }
                selected={Boolean(filters.postponedOnly)}
              />
              <div className={SEPARATOR} />
              <p className="px-3 pt-2 pb-1 font-semibold text-[#63636e] text-xs">
                {t("knownIssue")}
              </p>
              <DirectFilterButton
                count={conversationSummary?.direct.openSysbrazoTicket ?? 0}
                description={t("openTicketDescription")}
                icon={TicketCheckIcon}
                label={t("openTicket")}
                onClick={() =>
                  setValue(
                    "hasOpenSysbrazoTicket",
                    !filters.hasOpenSysbrazoTicket,
                  )
                }
                selected={Boolean(filters.hasOpenSysbrazoTicket)}
                tone="ticket"
              />
              <DirectFilterButton
                count={conversationSummary?.direct.massiveSysbrazoIncident ?? 0}
                description={t("massiveIncidentDescription")}
                icon={TriangleAlertIcon}
                label={t("massiveIncident")}
                onClick={() =>
                  setValue(
                    "hasMassiveSysbrazoIncident",
                    !filters.hasMassiveSysbrazoIncident,
                  )
                }
                selected={Boolean(filters.hasMassiveSysbrazoIncident)}
                tone="massive"
              />
              <div className={SEPARATOR} />
              <p className="px-3 pt-2 pb-1 font-semibold text-[#63636e] text-xs">
                {t("filterBy")}
              </p>
              <SubmenuButton
                icon={MessageCircleIcon}
                label={t("byWhatsappNumber")}
                onClick={() => setMenu("whatsappLines")}
                selected={Boolean(filters.whatsappInboxId)}
              />
              <SubmenuButton
                icon={MessagesSquareIcon}
                label={t("byChannel")}
                onClick={() => setMenu("channels")}
                selected={selectedChannels.length > 0}
              />
              <SubmenuButton
                icon={BotIcon}
                label={t("byBot")}
                onClick={() => setMenu("bots")}
                selected={Boolean(
                  filters.botCategory && filters.botCategory !== "all",
                )}
              />
              <SubmenuButton
                icon={UsersRoundIcon}
                label={t("byQueue")}
                onClick={() => setMenu("queues")}
                selected={Boolean(filters.queueId)}
              />
              <SubmenuButton
                icon={UsersRoundIcon}
                label={t("byAssignee")}
                onClick={() => setMenu("assignees")}
                selected={Boolean(filters.assigneeId)}
              />
              <SubmenuButton
                icon={CalendarDaysIcon}
                label={t("byCreatedAt")}
                onClick={() => setMenu("dates")}
                selected={Boolean(filters.createdAtRange)}
              />
            </div>
          )}

          {menu === "whatsappLines" && (
            <FilterSubmenu
              onBack={() => setMenu("root")}
              title={t("byWhatsappNumber")}
            >
              {whatsappInboxOptions.length === 0 ? (
                <p className="px-3 py-2 text-[#63636e] text-xs">
                  {t("noWhatsappLines")}
                </p>
              ) : (
                <div
                  aria-label={t("byWhatsappNumber")}
                  className="flex flex-col"
                  role="radiogroup"
                >
                  {whatsappInboxOptions.map((option) => {
                    const selected = filters.whatsappInboxId === option.value
                    return (
                      <Button
                        aria-checked={selected}
                        className={cn(
                          OPTION_ROW,
                          selected && OPTION_ROW_SELECTED,
                        )}
                        key={option.value}
                        onClick={() => {
                          setValue(
                            "whatsappInboxId",
                            selected ? undefined : option.value,
                          )
                          setMenu("root")
                        }}
                        role="radio"
                        type="button"
                        variant="ghost"
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <span
                            className={cn(
                              RADIO_BASE,
                              selected
                                ? "border-[#2a8c65] bg-[#2a8c65]"
                                : "border-[#a1a1a8] bg-white",
                            )}
                          >
                            {selected && (
                              <span className="size-1.5 rounded-full bg-white" />
                            )}
                          </span>
                          <span className="truncate">{option.label}</span>
                        </span>
                      </Button>
                    )
                  })}
                </div>
              )}
            </FilterSubmenu>
          )}

          {menu === "channels" && (
            <FilterSubmenu
              onBack={() => setMenu("root")}
              title={t("byChannel")}
            >
              <fieldset aria-label={t("byChannel")} className="flex flex-col">
                {inboxOptions
                  .filter((option) => option.value !== "omnichannel")
                  .map((option) => {
                    const channel = option.value as ChannelType
                    const selected = selectedChannels.includes(channel)
                    return (
                      <Button
                        aria-checked={selected}
                        className={cn(
                          OPTION_ROW,
                          selected && OPTION_ROW_SELECTED,
                        )}
                        key={channel}
                        onClick={() => toggleChannel(channel)}
                        role="checkbox"
                        type="button"
                        variant="ghost"
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <span
                            className={cn(
                              CHECKBOX_BASE,
                              selected
                                ? "border-[#2a8c65] bg-[#2a8c65]"
                                : "border-[#a1a1a8] bg-white",
                            )}
                          >
                            {selected && (
                              <CheckIcon className="size-3 text-white" />
                            )}
                          </span>
                          <InboxIcon
                            channel={channel}
                            showLabel={false}
                            size="small"
                          />
                          <span className="truncate">
                            {t(inboxChannelLabelKey[channel])}
                          </span>
                        </span>
                        <span className="font-medium text-[#525259] text-xs">
                          {channelCountByValue.get(channel) ?? 0}
                        </span>
                      </Button>
                    )
                  })}
              </fieldset>
            </FilterSubmenu>
          )}

          {menu === "assignees" && (
            <FilterSubmenu
              onBack={() => setMenu("root")}
              title={t("byAssignee")}
            >
              <div className="relative px-1 pb-1">
                <SearchIcon className="pointer-events-none absolute start-3 top-2.5 size-4 text-[#63636e]" />
                <Input
                  aria-label={commonT("actions.search")}
                  className="h-10 rounded-lg ps-8"
                  onChange={(event) => setAssigneeSearch(event.target.value)}
                  placeholder={commonT("actions.search")}
                  value={assigneeSearch}
                />
              </div>
              <div
                aria-label={t("byAssignee")}
                className="flex flex-col"
                role="radiogroup"
              >
                {visibleAssigneeOptions.map((option) => {
                  const selected = filters.assigneeId === option.value
                  return (
                    <Button
                      aria-checked={selected}
                      className={cn(
                        OPTION_ROW,
                        selected && OPTION_ROW_SELECTED,
                      )}
                      key={option.value}
                      onClick={() => {
                        setValue(
                          "assigneeId",
                          selected ? undefined : option.value,
                        )
                        setMenu("root")
                      }}
                      role="radio"
                      type="button"
                      variant="ghost"
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <span
                          className={cn(
                            RADIO_BASE,
                            selected
                              ? "border-[#2a8c65] bg-[#2a8c65]"
                              : "border-[#a1a1a8] bg-white",
                          )}
                        >
                          {selected && (
                            <span className="size-1.5 rounded-full bg-white" />
                          )}
                        </span>
                        <span className="truncate">{option.label}</span>
                      </span>
                      <span className="font-medium text-[#525259] text-xs">
                        {assigneeCountByValue.get(option.value) ?? 0}
                      </span>
                    </Button>
                  )
                })}
              </div>
            </FilterSubmenu>
          )}

          {menu === "bots" && (
            <FilterSubmenu onBack={() => setMenu("root")} title={t("byBot")}>
              <div
                aria-label={t("byBot")}
                className="flex flex-col"
                role="radiogroup"
              >
                {(["all", "bot", "human"] as const).map((category) => (
                  <Button
                    aria-checked={(filters.botCategory ?? "all") === category}
                    className={cn(
                      OPTION_ROW,
                      (filters.botCategory ?? "all") === category &&
                        OPTION_ROW_SELECTED,
                    )}
                    key={category}
                    onClick={() => {
                      setValue("botCategory", category)
                      setMenu("root")
                    }}
                    role="radio"
                    type="button"
                    variant="ghost"
                  >
                    {category === "all" && t("botCategory.all")}
                    {category === "bot" && t("botCategory.bot")}
                    {category === "human" && t("botCategory.human")}
                  </Button>
                ))}
              </div>
            </FilterSubmenu>
          )}

          {menu === "queues" && (
            <FilterSubmenu onBack={() => setMenu("root")} title={t("byQueue")}>
              <div
                aria-label={t("byQueue")}
                className="flex flex-col"
                role="radiogroup"
              >
                {assigneeOptions
                  .filter((option) => option.value.startsWith("t_"))
                  .map((option) => {
                    const queueId = option.value.slice(2)
                    const selected = filters.queueId === queueId
                    return (
                      <Button
                        aria-checked={selected}
                        className={cn(
                          OPTION_ROW,
                          selected && OPTION_ROW_SELECTED,
                        )}
                        key={option.value}
                        onClick={() => {
                          setValue("queueId", selected ? undefined : queueId)
                          setMenu("root")
                        }}
                        role="radio"
                        type="button"
                        variant="ghost"
                      >
                        <span className="truncate">{option.label}</span>
                      </Button>
                    )
                  })}
              </div>
            </FilterSubmenu>
          )}

          {menu === "dates" && (
            <FilterSubmenu
              onBack={() => setMenu("root")}
              title={t("byCreatedAt")}
            >
              <div
                aria-label={t("byCreatedAt")}
                className="flex flex-col"
                role="radiogroup"
              >
                {(
                  ["today", "yesterday", "last7Days", "last30Days"] as const
                ).map((preset) => {
                  const selected = filters.createdAtRange?.preset === preset
                  return (
                    <Button
                      aria-checked={selected}
                      className={cn(
                        OPTION_ROW,
                        selected && OPTION_ROW_SELECTED,
                      )}
                      key={preset}
                      onClick={() => setDatePreset(preset)}
                      role="radio"
                      type="button"
                      variant="ghost"
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <span
                          className={cn(
                            RADIO_BASE,
                            selected
                              ? "border-[#2a8c65] bg-[#2a8c65]"
                              : "border-[#a1a1a8] bg-white",
                          )}
                        >
                          {selected && (
                            <span className="size-1.5 rounded-full bg-white" />
                          )}
                        </span>
                        <span className="truncate">
                          {t(inboxDateRangeLabelKey[preset])}
                        </span>
                      </span>
                    </Button>
                  )
                })}
                <div className={SEPARATOR} />
                <Button
                  aria-checked={filters.createdAtRange?.preset === "custom"}
                  className={cn(
                    OPTION_ROW,
                    filters.createdAtRange?.preset === "custom" &&
                      OPTION_ROW_SELECTED,
                  )}
                  onClick={() => setDatePreset("custom")}
                  role="radio"
                  type="button"
                  variant="ghost"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <CalendarDaysIcon className="size-[18px] text-[#525259]" />
                    <span className="truncate">
                      {t(inboxDateRangeLabelKey.custom)}
                    </span>
                  </span>
                  <ChevronLeftIcon className="size-4 rotate-180 text-[#63636e] rtl:rotate-0" />
                </Button>
              </div>
            </FilterSubmenu>
          )}

          {menu === "customDate" && (
            <FilterSubmenu
              onBack={() => setMenu("dates")}
              title={t("dates.custom")}
            >
              <Calendar
                aria-label={t("dates.custom")}
                locale={resolveDateFnsLocale(locale)}
                mode="range"
                onSelect={(nextRange) => {
                  setCustomRange(nextRange)
                  if (nextRange?.from && nextRange.to) {
                    setValue("createdAtRange", {
                      preset: "custom",
                      from: nextRange.from,
                      to: nextRange.to,
                    })
                    setMenu("root")
                  }
                }}
                selected={customRange}
              />
            </FilterSubmenu>
          )}
        </PopoverContent>
      </Popover>

      <ContactFilterDialog
        btnTitle={t("advanced")}
        excludeFields={excludedFilterFields}
        inboxChannel={watchedChannel}
        trigger={
          <Button
            aria-label={t("advanced")}
            className={cn(
              "relative size-11 rounded-xl p-0",
              (filters.contactFilter?.conditions.length ?? 0) > 0 &&
                TRIGGER_ACTIVE,
            )}
            size="sm"
            type="button"
            variant="outline"
          >
            <ListFilterIcon className="size-5" />
            {(filters.contactFilter?.conditions.length ?? 0) > 0 && (
              <span className={TRIGGER_BADGE}>
                {filters.contactFilter?.conditions.length}
              </span>
            )}
          </Button>
        }
      />
    </div>
  )
}

function DirectFilterButton({
  count,
  description,
  icon: Icon,
  label,
  onClick,
  selected,
  tone,
}: {
  count: number
  description?: string
  icon: LucideIcon
  label: string
  onClick: () => void
  selected: boolean
  tone?: "ticket" | "massive"
}) {
  return (
    <Button
      aria-pressed={selected}
      className={cn(
        OPTION_ROW,
        description && "h-auto min-h-14 py-2",
        selected && OPTION_ROW_SELECTED,
      )}
      onClick={onClick}
      type="button"
      variant="ghost"
    >
      <span className="flex min-w-0 items-center gap-3">
        <Icon
          aria-hidden="true"
          className="size-[18px] shrink-0 text-[#525259]"
        />
        <span className="flex min-w-0 flex-col items-start gap-0.5">
          <span>{label}</span>
          {description && (
            <span className="whitespace-normal font-normal text-[#63636e] text-xs">
              {description}
            </span>
          )}
        </span>
      </span>
      <span
        className={cn(
          COUNT_PILL,
          selected && COUNT_PILL_SELECTED,
          tone === "ticket" && "bg-[#dce1fa] text-[#3d4c8b]",
          tone === "massive" && "bg-[#fbd9e1] text-[#a33753]",
        )}
      >
        {count}
      </span>
    </Button>
  )
}

function SubmenuButton({
  icon: Icon,
  label,
  onClick,
  selected,
}: {
  icon: LucideIcon
  label: string
  onClick: () => void
  selected: boolean
}) {
  return (
    <Button
      className={cn(OPTION_ROW, selected && OPTION_ROW_SELECTED)}
      onClick={onClick}
      type="button"
      variant="ghost"
    >
      <span className="flex items-center gap-3">
        <Icon className="size-[18px] text-[#525259]" />
        {label}
      </span>
      <ChevronLeftIcon className="size-4 rotate-180 text-[#63636e] rtl:rotate-0" />
    </Button>
  )
}

function FilterSubmenu({
  children,
  onBack,
  title,
}: {
  children: React.ReactNode
  onBack: () => void
  title: string
}) {
  const t = useTranslations()
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex h-10 items-center gap-2 ps-2">
        <Button
          aria-label={t("actions.back")}
          className="size-[18px] p-0 text-[#525259]"
          onClick={onBack}
          type="button"
          variant="ghost"
        >
          <ChevronLeftIcon className="size-[18px] rtl:rotate-180" />
        </Button>
        <span className={SUBMENU_TITLE}>{title}</span>
      </div>
      <div className={SEPARATOR} />
      {children}
    </div>
  )
}
