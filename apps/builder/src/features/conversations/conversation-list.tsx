"use client"

import {
  assignerFilterTypes,
  channelTypes,
  conversationBotCategories,
} from "@chatbotx.io/database/partials"
import { InputField } from "@chatbotx.io/ui/components/form/input-field"
import { SelectField } from "@chatbotx.io/ui/components/form/select-field"
import { Button } from "@chatbotx.io/ui/components/ui/button"
import { Form } from "@chatbotx.io/ui/components/ui/form"
import { Skeleton } from "@chatbotx.io/ui/components/ui/skeleton"
import {
  ClockIcon,
  SearchIcon,
  UserPlusIcon,
  UserRoundXIcon,
  XIcon,
} from "lucide-react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useTranslations } from "next-intl"
import { useEffect, useState } from "react"
import { useForm } from "react-hook-form"
import { type GridComponents, Virtuoso } from "react-virtuoso"
import { toast } from "sonner"
import { useDebouncedCallback } from "use-debounce"
import type { ConversationFilters } from "../chat/store/chat-store"
import { useChatStore } from "../chat/store/chat-store-provider"
import { CreateContactDialog } from "../contacts/create-contact-dialog"
import { useWhatsappInboxOptions } from "../inboxes/provider/inbox-hook"
import { useContactAssigneeOptions } from "../users/provider/user-hook"
import { ConversationFilter } from "./conversation-filter"
import ConversationItem from "./conversation-item"
import { ConversationStatusFilter } from "./conversation-status-filter"
import {
  inboxChannelLabelKey,
  inboxDateRangeLabelKey,
  inboxStatusTagLabelKey,
} from "./utils/inbox-labels"

export default function ConversationList({
  canViewEmailAndPhone = true,
  workspaceId,
}: {
  canViewEmailAndPhone?: boolean
  workspaceId: string
}) {
  const t = useTranslations()
  const inboxT = useTranslations("conversationInbox")
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const {
    conversations,
    loadMoreConversations,
    filters,
    setFilters,
    resetState,
    nextCursorConversation,
    isLoadingConversation,
    setActiveConversationId,
    initActiveConversationFromUrl,
    conversationSummary,
  } = useChatStore((state) => state)
  const assigneeOptions = useContactAssigneeOptions({ autoGroup: false })
  const whatsappInboxOptions = useWhatsappInboxOptions()

  const [showSearchInput, setShowSearchInput] = useState(false)

  // Check if there are more pages to load
  const hasNextPage =
    conversations.length === 0 || nextCursorConversation !== null

  const [page, setPage] = useState(1)
  // biome-ignore lint/correctness/useExhaustiveDependencies: wip
  useEffect(() => {
    loadMoreConversations(workspaceId).catch(() => {
      toast.error(t("messages.errorLoadingData"))
    })
  }, [page])

  // biome-ignore lint/correctness/useExhaustiveDependencies: run once on mount to resolve deep-linked conversation
  useEffect(() => {
    initActiveConversationFromUrl(workspaceId)
  }, [])

  // Load more items when reaching the end of the list
  const loadMoreItems = () => {
    if (!isLoadingConversation && hasNextPage) {
      setPage((prev) => prev + 1)
    }
  }

  const removeConversationIdFromUrl = () => {
    const params = new URLSearchParams(searchParams.toString())
    if (!params.has("conversationId")) {
      return
    }

    params.delete("conversationId")
    const queryString = params.toString()
    router.replace(queryString ? `?${queryString}` : pathname)
  }

  const handleChange = useDebouncedCallback(() => {
    removeConversationIdFromUrl()
    resetState()
    loadMoreConversations(workspaceId, {
      respectUrlConversationId: false,
    }).catch(() => {
      toast.error(t("messages.errorLoadingData"))
    })
  }, 300)

  const form = useForm<ConversationFilters>({
    defaultValues: {
      keyword: "",
      botCategory: conversationBotCategories.enum.all,
      channel: channelTypes.enum.omnichannel,
      assignedId: assignerFilterTypes.enum.all,
      tags: [],
      contactFilter: {
        operator: "and",
        conditions: [],
      },
    },
  })

  const hasTicketFilters = Boolean(
    filters.unreadOnly ||
      filters.mineOnly ||
      filters.unassignedOnly ||
      filters.postponedOnly ||
      filters.hasOpenSysbrazoTicket ||
      filters.hasMassiveSysbrazoIncident ||
      filters.channels?.length ||
      filters.assigneeId ||
      filters.queueId ||
      filters.whatsappInboxId ||
      (filters.botCategory && filters.botCategory !== "all") ||
      filters.createdAtRange,
  )
  const activeStatusTags = (filters.tags ?? []).filter(
    (tag) => tag !== "unread",
  )
  const hasAppliedFilters = hasTicketFilters || activeStatusTags.length > 0
  const selectedAssigneeLabel = assigneeOptions.find(
    (option) => option.value === filters.assigneeId,
  )?.label
  const clearFilters = () => {
    form.setValue("unreadOnly", undefined)
    form.setValue("mineOnly", undefined)
    form.setValue("unassignedOnly", undefined)
    form.setValue("postponedOnly", undefined)
    form.setValue("hasOpenSysbrazoTicket", undefined)
    form.setValue("hasMassiveSysbrazoIncident", undefined)
    form.setValue("channels", undefined)
    form.setValue("assigneeId", undefined)
    form.setValue("queueId", undefined)
    form.setValue("whatsappInboxId", undefined)
    form.setValue("botCategory", conversationBotCategories.enum.all)
    form.setValue("createdAtRange", undefined)
    form.setValue("tags", [])
  }

  useEffect(() => {
    const subscription = form.watch((values) => {
      setFilters(values as ConversationFilters)
      handleChange()
    })
    return () => subscription.unsubscribe()
  }, [form, handleChange, setFilters])

  return (
    <Form {...form}>
      <form className="flex h-full flex-col">
        <div className="mb-2 flex items-center gap-1">
          <div className="min-w-0 flex-1">
            <SelectField
              name="botCategory"
              options={[
                {
                  label: inboxT("botCategory.all"),
                  value: conversationBotCategories.enum.all,
                },
                {
                  label: inboxT("botCategory.human"),
                  value: conversationBotCategories.enum.human,
                },
                {
                  label: inboxT("botCategory.bot"),
                  value: conversationBotCategories.enum.bot,
                },
              ]}
            />
          </div>

          <Button
            aria-label={t("actions.search")}
            className="size-11 rounded-xl p-0"
            onClick={() => {
              setShowSearchInput(!showSearchInput)
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            <SearchIcon className="size-5" />
          </Button>

          <CreateContactDialog
            trigger={
              <Button
                aria-label={t("actions.addNew")}
                className="size-11 rounded-xl p-0"
                size="sm"
                variant="outline"
              >
                <UserPlusIcon className="size-5" />
              </Button>
            }
            workspaceId={workspaceId}
          />

          <ConversationFilter canViewEmailAndPhone={canViewEmailAndPhone} />
          <ConversationStatusFilter />
        </div>

        <div className="flex min-h-0 flex-1 flex-col">
          {showSearchInput && (
            <InputField
              className="mb-2"
              name="keyword"
              placeholder={t("actions.search")}
              {...{
                onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
                  if (event.key === "Enter") {
                    event.preventDefault()
                  }
                },
              }}
            />
          )}
          {conversationSummary && (
            <div className="mb-2 flex flex-col gap-2 px-1">
              {hasAppliedFilters ? (
                <div className="flex flex-wrap items-center gap-2">
                  {activeStatusTags.map((tag) => (
                    <AppliedFilterChip
                      key={tag}
                      label={t(inboxStatusTagLabelKey[tag])}
                      onRemove={() =>
                        form.setValue(
                          "tags",
                          (filters.tags ?? []).filter(
                            (selectedTag) => selectedTag !== tag,
                          ),
                        )
                      }
                    />
                  ))}
                  {filters.unreadOnly && (
                    <AppliedFilterChip
                      label={inboxT("unread")}
                      onRemove={() => form.setValue("unreadOnly", undefined)}
                    />
                  )}
                  {filters.mineOnly && (
                    <AppliedFilterChip
                      label={inboxT("mine")}
                      onRemove={() => form.setValue("mineOnly", undefined)}
                    />
                  )}
                  {filters.unassignedOnly && (
                    <AppliedFilterChip
                      label={inboxT("unassigned")}
                      onRemove={() =>
                        form.setValue("unassignedOnly", undefined)
                      }
                    />
                  )}
                  {filters.postponedOnly && (
                    <AppliedFilterChip
                      label={inboxT("postponed")}
                      onRemove={() => form.setValue("postponedOnly", undefined)}
                    />
                  )}
                  {filters.hasOpenSysbrazoTicket && (
                    <AppliedFilterChip
                      label={inboxT("openTicket")}
                      onRemove={() =>
                        form.setValue("hasOpenSysbrazoTicket", undefined)
                      }
                    />
                  )}
                  {filters.hasMassiveSysbrazoIncident && (
                    <AppliedFilterChip
                      label={inboxT("massiveIncident")}
                      onRemove={() =>
                        form.setValue("hasMassiveSysbrazoIncident", undefined)
                      }
                    />
                  )}
                  {filters.channels?.map((channel) => (
                    <AppliedFilterChip
                      key={channel}
                      label={inboxT(inboxChannelLabelKey[channel])}
                      onRemove={() =>
                        form.setValue(
                          "channels",
                          filters.channels?.filter(
                            (selectedChannel) => selectedChannel !== channel,
                          ),
                        )
                      }
                    />
                  ))}
                  {filters.whatsappInboxId && (
                    <AppliedFilterChip
                      label={
                        whatsappInboxOptions.find(
                          (option) => option.value === filters.whatsappInboxId,
                        )?.label ?? inboxT("byWhatsappNumber")
                      }
                      onRemove={() =>
                        form.setValue("whatsappInboxId", undefined)
                      }
                    />
                  )}
                  {selectedAssigneeLabel && (
                    <AppliedFilterChip
                      label={selectedAssigneeLabel}
                      onRemove={() => form.setValue("assigneeId", undefined)}
                    />
                  )}
                  {filters.queueId && (
                    <AppliedFilterChip
                      label={
                        assigneeOptions.find(
                          (option) => option.value === `t_${filters.queueId}`,
                        )?.label ?? inboxT("byQueue")
                      }
                      onRemove={() => form.setValue("queueId", undefined)}
                    />
                  )}
                  {filters.botCategory === "bot" && (
                    <AppliedFilterChip
                      label={inboxT("botCategory.bot")}
                      onRemove={() =>
                        form.setValue(
                          "botCategory",
                          conversationBotCategories.enum.all,
                        )
                      }
                    />
                  )}
                  {filters.botCategory === "human" && (
                    <AppliedFilterChip
                      label={inboxT("botCategory.human")}
                      onRemove={() =>
                        form.setValue(
                          "botCategory",
                          conversationBotCategories.enum.all,
                        )
                      }
                    />
                  )}
                  {filters.createdAtRange && (
                    <AppliedFilterChip
                      label={inboxT(
                        inboxDateRangeLabelKey[filters.createdAtRange.preset],
                      )}
                      onRemove={() =>
                        form.setValue("createdAtRange", undefined)
                      }
                    />
                  )}
                  <Button
                    className="h-7 px-0 font-medium text-[#63636e] text-xs hover:bg-transparent hover:text-[#09090b] hover:underline dark:text-[#a8a8b0]"
                    onClick={clearFilters}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    {t("actions.clear")}
                  </Button>
                </div>
              ) : (
                <div className="flex min-h-7 items-center justify-between gap-2">
                  <span className="text-[#63636e] text-xs dark:text-[#a8a8b0]">
                    {inboxT("summary.total", {
                      total: conversationSummary.total,
                    })}
                  </span>
                  <div className="flex items-center gap-1">
                    {conversationSummary.direct.postponed > 0 && (
                      <Button
                        className="h-[19px] gap-1 rounded-[10px] border-0 bg-[#e3f1ea] py-[3px] ps-[7px] pe-2 font-medium text-[#176647] text-[11px] hover:bg-[#d8ece2] dark:bg-[#16301f] dark:text-[#8fd9b6] dark:hover:bg-[#1b3a26]"
                        onClick={() => form.setValue("postponedOnly", true)}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        <ClockIcon className="size-3" />
                        {inboxT("summary.postponed", {
                          count: conversationSummary.direct.postponed,
                        })}
                      </Button>
                    )}
                    {conversationSummary.direct.unassigned > 0 && (
                      <Button
                        className="h-[19px] gap-1 rounded-[10px] border-0 bg-[#fff4d6] py-[3px] ps-[7px] pe-2 font-medium text-[#8a5900] text-[11px] hover:bg-[#fdebc2] dark:bg-[#3d2f10] dark:text-[#ffd98a] dark:hover:bg-[#4a3a14]"
                        onClick={() => form.setValue("unassignedOnly", true)}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        <UserRoundXIcon className="size-3" />
                        {inboxT("summary.unassigned", {
                          count: conversationSummary.direct.unassigned,
                        })}
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
          <Virtuoso
            className="min-h-0 flex-1"
            components={{
              List: ConversationListList,
              Footer: ConversationListFooter,
            }}
            data={conversations}
            itemContent={(_, item) => (
              <ConversationItem
                conversation={item}
                onSelect={() => {
                  const params = new URLSearchParams(searchParams.toString())
                  params.set("conversationId", item.id.toString())
                  router.replace(`?${params.toString()}`)
                  setActiveConversationId(item.id)
                }}
              />
            )}
            rangeChanged={({ endIndex }) => {
              if (endIndex >= conversations.length - 5) {
                loadMoreItems()
              }
            }}
          />
        </div>
      </form>
    </Form>
  )
}

function AppliedFilterChip({
  label,
  onRemove,
}: {
  label: string
  onRemove: () => void
}) {
  const t = useTranslations("conversationInbox")

  return (
    <Button
      aria-label={t("removeFilter", { filter: label })}
      className="h-[27px] gap-1.5 rounded-[14px] border border-[#2a8c65] bg-[#e3f1ea] py-[5px] ps-[10px] pe-2 font-medium text-[#176647] text-xs hover:bg-[#d8ece2] hover:text-[#176647] dark:border-[#2a8c65] dark:bg-[#16301f] dark:text-[#8fd9b6] dark:hover:bg-[#1b3a26]"
      onClick={onRemove}
      size="sm"
      type="button"
      variant="outline"
    >
      <span className="max-w-28 truncate">{label}</span>
      <XIcon className="size-3.5" />
    </Button>
  )
}

const ConversationListFooter: GridComponents["Footer"] = () => {
  const { isLoadingConversation } = useChatStore((state) => state)

  return isLoadingConversation ? (
    <div className="flex items-center space-x-2 px-3 py-2">
      <Skeleton className="h-12 w-12 rounded-full" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-4 w-full" />
      </div>
    </div>
  ) : null
}

const ConversationListList: GridComponents["List"] = ({
  children,
  ...props
}) => (
  <div {...props} className="virtuoso-item-list flex flex-col gap-1">
    {children}
  </div>
)
