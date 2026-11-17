"use client"

import type { ChannelType } from "@chatbotx.io/database/partials"
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@chatbotx.io/ui/components/ui/avatar"
import { Badge } from "@chatbotx.io/ui/components/ui/badge"
import { Button } from "@chatbotx.io/ui/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@chatbotx.io/ui/components/ui/tooltip"
import { cn } from "@chatbotx.io/ui/lib/utils"
import { formatDistanceToNowStrict, isAfter } from "date-fns"
import {
  MessageCircleMoreIcon,
  StarIcon,
  UserRoundIcon,
  UserRoundXIcon,
  UsersRoundIcon,
} from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { useEffect, useMemo } from "react"
import { toast } from "sonner"
import { useChatStore } from "../chat/store/chat-store-provider"
import { useAvatarUrl } from "../contacts/utils"
import { InboxIcon } from "../inboxes/components/inbox-icon"
import { readConversationAction } from "./actions/read-conversation.action"
import { resolveLastMessagePreview } from "./queries/resolve-last-message-preview"
import type { ListConversationItemResource } from "./schema/resource"
import { adBadgeLabelKey, selectAdBadge } from "./utils/ad-badge"
import { resolveDateFnsLocale } from "./utils/date-fns-locale"

type ConversationItemProps = {
  conversation: ListConversationItemResource
  onSelect: () => void
}

// Figma reference A-01/A-02: the channel icon sits on a solid brand-colored
// circle over the avatar's bottom-right corner, with a white ring.
const CHANNEL_BADGE_BG: Record<ChannelType, string> = {
  whatsapp: "#25d366",
  messenger: "#0084ff",
  instagram: "#e1306c",
  telegram: "#2aabee",
  zalo: "#0068ff",
  tiktok: "#111111",
  webchat: "#2a8c65",
  smtp: "#64748b",
  api: "#7c3aed",
  omnichannel: "#94a3b8",
}

const ASSIGNMENT_PILL_CLASS =
  "inline-flex h-[19px] max-w-28 shrink-0 items-center gap-1 rounded-[10px] bg-[#f4f4f5] ps-[7px] pe-2 py-[3px] font-medium text-[11px] text-[#525259] dark:bg-slate-800 dark:text-gray-300"

const UNASSIGNED_PILL_CLASS =
  "inline-flex h-[19px] shrink-0 items-center gap-1 rounded-[10px] bg-[#fff4d6] ps-[7px] pe-2 py-[3px] font-medium text-[11px] text-[#8a5900] dark:bg-[#3d2f10] dark:text-[#ffd98a]"

const NO_DATA = ""

const rowStateClass = ({
  hasMassiveIncident,
  hasOpenTicket,
  isActive,
}: {
  hasMassiveIncident: boolean
  hasOpenTicket: boolean
  isActive: boolean
}) => {
  if (isActive) {
    return "border-[#aeeacc] bg-[#fbfdfc] hover:bg-[#f6fbf8] dark:border-emerald-900 dark:bg-emerald-950/30 dark:hover:bg-emerald-950/40"
  }
  if (hasMassiveIncident) {
    return "border-[#b22b26] bg-[#fce8e5] hover:bg-[#f9ddd8] dark:border-red-900 dark:bg-red-950/30 dark:hover:bg-red-950/40"
  }
  if (hasOpenTicket) {
    return "border-[#3c4c61] bg-[#e7edf4] hover:bg-[#dce5ef] dark:border-slate-700 dark:bg-slate-900/70 dark:hover:bg-slate-800"
  }
  return "border-[#ccd6e5] bg-[#f9fafc] hover:bg-[#f2f5f9] dark:border-slate-800 dark:bg-slate-900/40 dark:hover:bg-slate-800/50"
}

function AssignmentPill({
  assignedUserName,
  teamName,
}: {
  assignedUserName: string
  teamName: string
}) {
  if (teamName) {
    return (
      <span className={ASSIGNMENT_PILL_CLASS}>
        <UsersRoundIcon className="size-3" />
        <span className="truncate">{teamName}</span>
      </span>
    )
  }

  if (!assignedUserName) {
    return null
  }

  return (
    <span className={ASSIGNMENT_PILL_CLASS}>
      <UserRoundIcon className="size-3" />
      <span className="truncate">{assignedUserName}</span>
    </span>
  )
}

// The reference shows the contact's country flag pinned over the avatar. The
// server resolves an ISO-3166 code from `Contact.country` or the phone number;
// channels without reliable geography (webchat, Messenger, Instagram) send null
// and the row renders without a flag.
const flagEmoji = (countryCode: string | null | undefined) => {
  if (!countryCode) {
    return null
  }
  return String.fromCodePoint(
    ...countryCode
      .toUpperCase()
      .split("")
      .map((letter) => 0x1_f1_e6 + letter.charCodeAt(0) - 65),
  )
}

// Violet palette for the "Ads" pill. Applied as an inline style (not Tailwind
// classes) because the pill renders through base-ui's `TooltipTrigger
// render={...}`, which does not reliably forward utility classNames to the
// underlying element — inline style always lands.
const AD_BADGE_STYLE = {
  backgroundColor: "#ede9fe",
  borderColor: "#ddd6fe",
  color: "#6d28d9",
} as const

// Compact violet "Ads" pill shown on the conversation row's bottom line when
// the contact arrived from a Meta ad. The ad title (when present) is surfaced
// in a tooltip. Channel-specific label (CTWA/CTM/CTID) is resolved by the caller.
function AdBadgePill({
  label,
  adTitle,
}: {
  label: string
  adTitle: string | null
}) {
  const pill = (
    <Badge
      className="h-[19px] shrink-0 rounded-[10px] px-1.5 py-0 font-medium text-[11px] leading-4"
      style={AD_BADGE_STYLE}
      variant="outline"
    >
      {label}
    </Badge>
  )

  if (!adTitle) {
    return pill
  }

  return (
    <Tooltip>
      <TooltipTrigger render={pill} />
      <TooltipContent align="center" side="top">
        {adTitle}
      </TooltipContent>
    </Tooltip>
  )
}

export default function ConversationItem({
  conversation,
  onSelect,
}: ConversationItemProps) {
  const t = useTranslations()
  const inboxT = useTranslations("conversationInbox")
  const locale = useLocale()
  const { activeConversationId, readConversation } = useChatStore(
    (state) => state,
  )
  const isActive = conversation.id === activeConversationId
  const avatarUrl = useAvatarUrl(conversation.contact)
  const lastMessage = conversation.messages?.[0]
  const previewText = resolveLastMessagePreview(lastMessage, t)
  const isUnread = Boolean(
    conversation.lastActivityAt &&
      (!conversation.agentLastReadAt ||
        isAfter(conversation.lastActivityAt, conversation.agentLastReadAt)),
  )
  const conversationInbox =
    conversation.contactInboxes.find(
      (contactInbox) => contactInbox.id === lastMessage?.contactInboxId,
    ) ?? conversation.contactInboxes[0]
  const channel = conversationInbox?.channel as ChannelType | undefined
  const flag = flagEmoji(conversation.countryCode)
  const assignedUserName =
    conversation.assignedUser?.name ||
    conversation.assignedUser?.email ||
    t("assignAdmin.user")
  const teamName = conversation.assignedInboxTeamId
    ? (conversation.assignedInboxTeam?.name ?? t("fields.team.label"))
    : NO_DATA
  // Show one "Ads" badge if ANY of this conversation's contactInboxes came
  // from a Meta ad (WhatsApp CTWA or Messenger/Instagram CTM/CTID) — mirrors
  // WATI's "CTWA" tag. `adReferral` is computed server-side per contactInbox
  // (see `resolveAdReferral`); `selectAdBadge` picks the first non-empty
  // adTitle for the tooltip independently of which inbox triggered the badge.
  const adBadge = selectAdBadge(conversation.contactInboxes)
  const ticketStatus = conversation.sysbrazoTicketStatus
  const hasOpenTicket = Boolean(
    ticketStatus?.ticketStatusVerified && ticketStatus.hasOpenTicket,
  )
  const hasMassiveIncident = Boolean(
    ticketStatus?.ticketStatusVerified && ticketStatus.hasMassiveIncident,
  )

  const contactAvatar = useMemo(
    () => (
      <Avatar className="size-12">
        <AvatarImage
          alt={conversation.contact?.fullName ?? ""}
          className="object-cover"
          src={avatarUrl}
        />
        <AvatarFallback className="bg-[#d1d6de] font-medium text-[#09090b] text-[17px] dark:bg-zinc-100 dark:text-zinc-800">
          {conversation.contact?.fullName?.slice(0, 2)}
        </AvatarFallback>
      </Avatar>
    ),
    [conversation.contact, avatarUrl],
  )

  const { execute } = useAction(
    readConversationAction.bind(
      null,
      conversation.workspaceId,
      conversation.id,
    ),
    {
      onSuccess: () => {
        readConversation(conversation.id)
      },
      onError: ({ error }) => {
        if (error.serverError) {
          toast.error(error.serverError)
        }
      },
    },
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: execute is not a dependency
  useEffect(() => {
    if (isActive) {
      execute()
    }
  }, [isActive])

  return (
    <div className="w-full">
      <Button
        className={cn(
          "relative h-auto w-full items-start justify-start gap-3 overflow-hidden rounded-xl border px-4 py-3 text-start font-normal",
          rowStateClass({ hasMassiveIncident, hasOpenTicket, isActive }),
        )}
        onClick={() => onSelect()}
        type="button"
        variant="ghost"
      >
        {(hasMassiveIncident || hasOpenTicket) && (
          <span
            aria-hidden="true"
            className={cn(
              "absolute inset-y-0 start-0 w-1",
              hasMassiveIncident ? "bg-[#b22b26]" : "bg-[#3c4c61]",
            )}
          />
        )}
        <div className="relative shrink-0">
          {contactAvatar}
          {channel && (
            <span
              className="absolute -end-1 -bottom-1 flex size-6 items-center justify-center rounded-xl border-2 border-white dark:border-slate-900"
              style={{ backgroundColor: CHANNEL_BADGE_BG[channel] }}
            >
              <InboxIcon
                channel={channel}
                iconClassName="size-3.5 fill-white text-white"
                showLabel={false}
                size="small"
                wrapperClassName="gap-0"
              />
            </span>
          )}
          {flag && (
            <span className="absolute -start-1 -bottom-1 flex h-[13px] w-[18px] items-center justify-center overflow-hidden rounded-[2.5px] border-[1.5px] border-white bg-white text-[9px] leading-none dark:border-slate-900">
              {flag}
            </span>
          )}
          {conversation.followed && (
            <StarIcon className="absolute -end-1 -top-1 size-3.5 fill-yellow-400 text-yellow-500" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={cn(
                "truncate text-start text-[#09090b] text-[15px] dark:text-gray-100",
                isUnread ? "font-semibold" : "font-medium",
              )}
            >
              {conversation.contact?.fullName}
            </span>
            <span className="flex shrink-0 items-center gap-1.5 text-[#63636e] text-xs dark:text-gray-400">
              {isUnread && (
                <span className="size-2 rounded-[4px] bg-[#2a8c65]" />
              )}
              {formatDistanceToNowStrict(
                conversation.lastActivityAt ?? conversation.createdAt,
                {
                  addSuffix: true,
                  locale: resolveDateFnsLocale(locale),
                },
              )}
            </span>
          </div>
          <div
            className={cn(
              "mt-0.5 w-full truncate text-start text-[13px]",
              isUnread
                ? "font-medium text-[#09090b] dark:text-gray-200"
                : "text-[#63636e] dark:text-gray-400",
            )}
          >
            {previewText}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              {adBadge && (
                <AdBadgePill
                  adTitle={adBadge.adTitle}
                  label={t(adBadgeLabelKey(adBadge.channel))}
                />
              )}
              {hasOpenTicket && ticketStatus && (
                <Badge
                  className="h-[19px] shrink-0 rounded-[10px] border-[#cbd5e1] bg-[#eef1f5] px-1.5 py-0 font-medium text-[#475569] text-[11px] leading-4 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  variant="outline"
                >
                  {inboxT("tickets", {
                    count: ticketStatus.openTicketCount,
                  })}
                </Badge>
              )}
              {ticketStatus && ticketStatus.ticketStatusVerified === false && (
                <Badge
                  className="h-[19px] shrink-0 rounded-[10px] border-[#e0c98a] bg-[#fff8e6] px-1.5 py-0 font-medium text-[#8a5900] text-[11px] leading-4 dark:border-[#5a4a1c] dark:bg-[#3d2f10] dark:text-[#ffd98a]"
                  variant="outline"
                >
                  {inboxT("ticketStatusUnverified")}
                </Badge>
              )}
              <AssignmentPill
                assignedUserName={
                  conversation.assignedUserId ? assignedUserName : NO_DATA
                }
                teamName={teamName}
              />
              {!(
                conversation.assignedUserId || conversation.assignedInboxTeamId
              ) && (
                <span className={UNASSIGNED_PILL_CLASS}>
                  <UserRoundXIcon className="size-3" />
                  {inboxT("unassigned")}
                </span>
              )}
            </div>
            <span className="flex shrink-0 items-center gap-1 font-medium text-[#525259] text-xs dark:text-gray-300">
              <MessageCircleMoreIcon className="size-3.5" />
              {conversation.messageCount}
            </span>
          </div>
        </div>
      </Button>
    </div>
  )
}
