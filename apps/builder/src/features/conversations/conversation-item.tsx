"use client"

import type { ChannelType } from "@chatbotx.io/database/partials"
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@chatbotx.io/ui/components/ui/avatar"
import { Badge } from "@chatbotx.io/ui/components/ui/badge"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@chatbotx.io/ui/components/ui/tooltip"
import { cn } from "@chatbotx.io/ui/lib/utils"
import { format, formatDistanceToNowStrict, isAfter } from "date-fns"
import {
  AlertTriangleIcon,
  ClockIcon,
  GlobeIcon,
  MessageSquareIcon,
  StarIcon,
  TicketIcon,
  UserRoundIcon,
  UserRoundXIcon,
} from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { useAction } from "next-safe-action/hooks"
import { type MouseEvent, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"
import { useChatSettings } from "@/features/chat-settings/provider/chat-settings-context"
import { useChatStore } from "../chat/store/chat-store-provider"
import { sysbrazoTicketsHref } from "../contacts/sysbrazo-panel/ticket-anchors"
import { useAvatarUrl } from "../contacts/utils"
import { InboxIcon } from "../inboxes/components/inbox-icon"
import { useContactAssigneeOptions } from "../users/provider/user-hook"
import { readConversationAction } from "./actions/read-conversation.action"
import { isAttentionTimeoutReached } from "./queries/attention-timeout"
import { resolveLastMessagePreview } from "./queries/resolve-last-message-preview"
import type { ListConversationItemResource } from "./schema/resource"
import { adBadgeLabelKey, selectAdBadge } from "./utils/ad-badge"
import { resolveDateFnsLocale } from "./utils/date-fns-locale"
import { resolveWaitingMarker } from "./utils/waiting-marker"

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
  webchat: "#4f46e5",
  smtp: "#64748b",
  api: "#7c3aed",
  omnichannel: "#94a3b8",
}

const ASSIGNMENT_PILL_CLASS =
  "inline-flex h-[19px] max-w-28 shrink-0 items-center gap-1 rounded-[10px] bg-[#f4f4f5] ps-[7px] pe-2 py-[3px] font-medium text-[11px] text-[#525259] dark:bg-slate-800 dark:text-gray-300"

const UNASSIGNED_PILL_CLASS =
  "inline-flex h-[19px] shrink-0 items-center gap-1 rounded-[10px] bg-[#fff4d6] ps-[7px] pe-2 py-[3px] font-medium text-[11px] text-[#8a5900] dark:bg-[#3d2f10] dark:text-[#ffd98a]"

const NO_DATA = ""
const NAME_WHITESPACE = /\s+/
const WAITING_MARKER_CLASS: Record<string, string> = {
  green: "border-s-4 border-s-emerald-400",
  yellow: "border-s-4 border-s-amber-400",
  red: "border-s-4 border-s-red-400",
}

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
    return "border-[#86e2b8] bg-[#f2fbf6] group-hover:bg-[#eaf8f0] dark:border-emerald-700 dark:bg-emerald-950/30 dark:group-hover:bg-emerald-950/40"
  }
  if (hasMassiveIncident) {
    return "border-[#f5cfd8] bg-white group-hover:bg-[#fff7f8] dark:border-rose-900 dark:bg-slate-900 dark:group-hover:bg-slate-800"
  }
  if (hasOpenTicket) {
    return "border-[#aabaf7] bg-[#f4f4f5] group-hover:bg-[#eeeeef] dark:border-indigo-700 dark:bg-slate-900/70 dark:group-hover:bg-slate-800"
  }
  return "border-[#ccd6e5] bg-[#f9fafc] group-hover:bg-[#f2f5f9] dark:border-slate-800 dark:bg-slate-900/40 dark:group-hover:bg-slate-800/50"
}

function AssignmentPill({ assignedUserName }: { assignedUserName: string }) {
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

const shortAgentName = (name: string): string => {
  const parts = name.trim().split(NAME_WHITESPACE)
  if (parts.length < 2 || name.includes("@")) {
    return name
  }
  return `${parts[0]} ${parts.at(-1)?.[0]}.`
}

const ticketNumber = (id: string): string =>
  id.startsWith("#") ? id : `#${id}`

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
      className="pointer-events-auto relative z-20 h-[19px] shrink-0 rounded-[10px] px-1.5 py-0 font-medium text-[11px] leading-4"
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
  const postponeT = useTranslations("postponeChat")
  const locale = useLocale()
  const chatSettings = useChatSettings()
  const assigneeOptions = useContactAssigneeOptions({ autoGroup: false })
  const { activeConversationId, readConversation, focusConversationTickets } =
    useChatStore((state) => state)
  const isActive = conversation.id === activeConversationId
  const markerConfigured = Boolean(
    conversation.countryCode && chatSettings.markers.length > 0,
  )
  const timeoutConfigured = Boolean(
    conversation.attentionTimeoutSeconds &&
      conversation.attentionTimeoutSeconds > 0,
  )
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    if (!(markerConfigured || timeoutConfigured)) {
      return
    }
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [markerConfigured, timeoutConfigured])
  const avatarUrl = useAvatarUrl(conversation.contact)
  const lastMessage = conversation.messages?.[0]
  const previewText = resolveLastMessagePreview(lastMessage, t)
  const isUnread = Boolean(
    conversation.lastActivityAt &&
      (!conversation.agentLastReadAt ||
        isAfter(conversation.lastActivityAt, conversation.agentLastReadAt)),
  )
  const waitingMarker = resolveWaitingMarker({
    settings: chatSettings.markers,
    countryCode: conversation.countryCode,
    lastMessageAt: lastMessage?.createdAt ?? null,
    lastMessageFromContact: lastMessage?.senderType === "contact",
    assignedUserId: conversation.assignedUserId,
    nowMs,
  })
  const attentionTimedOut = isAttentionTimeoutReached({
    timeoutSeconds: conversation.attentionTimeoutSeconds,
    lastMessageAt: lastMessage?.createdAt,
    nowMs,
  })
  const postponedUntil = conversation.postponedUntil
    ? new Date(conversation.postponedUntil)
    : null
  const isPostponed = Boolean(
    postponedUntil && isAfter(postponedUntil, new Date()),
  )
  const conversationInbox =
    conversation.contactInboxes.find(
      (contactInbox) => contactInbox.id === lastMessage?.contactInboxId,
    ) ?? conversation.contactInboxes[0]
  const channel = conversationInbox?.channel as ChannelType | undefined
  const flag = flagEmoji(conversation.countryCode)
  let assigneeId: string | null = null
  if (conversation.assignedUserId) {
    assigneeId = `u_${conversation.assignedUserId}`
  } else if (conversation.assignedInboxTeamId) {
    assigneeId = `t_${conversation.assignedInboxTeamId}`
  }
  const assigneeOption = assigneeOptions.find(
    (option) => option.value === assigneeId,
  )
  const assignedUser =
    conversation.assignedUser?.id === conversation.assignedUserId
      ? conversation.assignedUser
      : null
  const assignedTeam =
    conversation.assignedInboxTeam?.id === conversation.assignedInboxTeamId
      ? conversation.assignedInboxTeam
      : null
  let assigneeName = NO_DATA
  if (conversation.assignedUserId) {
    assigneeName = shortAgentName(
      assigneeOption?.label ||
        assignedUser?.name ||
        assignedUser?.email ||
        t("assignAdmin.user"),
    )
  } else if (conversation.assignedInboxTeamId) {
    assigneeName =
      assigneeOption?.label || assignedTeam?.name || t("fields.inboxTeam.label")
  }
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
  const singleTicketId =
    ticketStatus?.openTicketCount === 1
      ? ticketStatus.openTicketDisplayIds[0]
      : undefined

  // Enlace del ticket (#15860 puntos 5 y 6): selecciona la conversación y pide
  // al panel de contacto que abra la sección de tickets con el foco puesto en
  // el ticket. El href existe para copiar/compartir y para navegar sin script.
  const handleTicketLink =
    (displayId?: string) => (event: MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault()
      onSelect()
      focusConversationTickets(conversation.id, displayId ?? null)
    }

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
    if (isActive && !chatSettings.readOnlyOnReply) {
      execute()
    }
  }, [isActive, chatSettings.readOnlyOnReply])

  return (
    <div className="group relative w-full">
      {/* Acción principal de la tarjeta como capa estirada: permite que el
          enlace del ticket sea un <a> real, sin anidar controles interactivos. */}
      <button
        className="absolute inset-0 z-10 cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => onSelect()}
        type="button"
      >
        <span className="sr-only">{conversation.contact?.fullName ?? ""}</span>
      </button>
      <div
        className={cn(
          "relative flex w-full flex-col items-stretch overflow-hidden rounded-xl border p-0 text-start",
          waitingMarker && WAITING_MARKER_CLASS[waitingMarker],
          rowStateClass({ hasMassiveIncident, hasOpenTicket, isActive }),
        )}
      >
        {(hasMassiveIncident || hasOpenTicket) && (
          <span
            className={cn(
              "flex items-center gap-1.5 px-3 py-1 font-semibold text-xs",
              hasMassiveIncident
                ? "bg-[#fbd9e1] text-[#a33753]"
                : "bg-[#dce1fa] text-[#3d4c8b]",
            )}
          >
            {hasMassiveIncident ? (
              <AlertTriangleIcon aria-hidden="true" className="size-3.5" />
            ) : (
              <TicketIcon aria-hidden="true" className="size-3.5" />
            )}
            {hasMassiveIncident
              ? inboxT("bandMassive")
              : inboxT("bandOpenTicket")}
            {singleTicketId && (
              <>
                {" "}
                <a
                  className="relative z-20 underline-offset-2 hover:underline"
                  href={sysbrazoTicketsHref(conversation.id, singleTicketId)}
                  onClick={handleTicketLink(singleTicketId)}
                >
                  {ticketNumber(singleTicketId)}
                </a>
              </>
            )}
          </span>
        )}
        <div className="pointer-events-none flex w-full items-start gap-3 px-4 py-3">
          <div className="relative shrink-0">
            {contactAvatar}
            {channel && (
              <span
                className="absolute -end-1 -bottom-1 flex size-6 items-center justify-center rounded-xl border-2 border-white dark:border-slate-900"
                style={{ backgroundColor: CHANNEL_BADGE_BG[channel] }}
              >
                {channel === "webchat" ? (
                  <GlobeIcon
                    aria-hidden="true"
                    className="size-3.5 text-white"
                  />
                ) : (
                  <InboxIcon
                    channel={channel}
                    iconClassName="size-3.5 fill-white text-white"
                    showLabel={false}
                    size="small"
                    wrapperClassName="gap-0"
                  />
                )}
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
                  <a
                    className="pointer-events-auto relative z-20 inline-flex h-[19px] shrink-0 items-center gap-1 rounded-[10px] border border-[#dce1fa] bg-[#dce1fa] px-1.5 py-0 font-medium text-[#3d4c8b] text-[11px] leading-4 hover:bg-[#cfd7f8] dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-200 dark:hover:bg-indigo-900"
                    href={sysbrazoTicketsHref(conversation.id, singleTicketId)}
                    onClick={handleTicketLink(singleTicketId)}
                  >
                    <TicketIcon aria-hidden="true" className="size-3" />
                    {singleTicketId
                      ? ticketNumber(singleTicketId)
                      : inboxT("tickets", {
                          count: ticketStatus.openTicketCount,
                        })}
                  </a>
                )}
                {ticketStatus &&
                  ticketStatus.ticketStatusVerified === false && (
                    <Badge
                      className="h-[19px] shrink-0 rounded-[10px] border-[#e0c98a] bg-[#fff8e6] px-1.5 py-0 font-medium text-[#8a5900] text-[11px] leading-4 dark:border-[#5a4a1c] dark:bg-[#3d2f10] dark:text-[#ffd98a]"
                      variant="outline"
                    >
                      {inboxT("ticketStatusUnverified")}
                    </Badge>
                  )}
                {isPostponed && postponedUntil && (
                  <span className="inline-flex h-[19px] shrink-0 items-center gap-1 rounded-[10px] border border-[#e0c98a] bg-[#fff8e6] px-1.5 py-0 font-medium text-[#8a5900] text-[11px] leading-4 dark:border-[#5a4a1c] dark:bg-[#3d2f10] dark:text-[#ffd98a]">
                    <ClockIcon aria-hidden="true" className="size-3" />
                    {postponeT("rowLabel", {
                      time: format(postponedUntil, "HH:mm"),
                    })}
                  </span>
                )}
                {attentionTimedOut && (
                  <Badge
                    className="h-[19px] shrink-0 rounded-[10px] border-red-200 bg-red-50 px-1.5 py-0 font-medium text-[11px] text-red-700 leading-4 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
                    variant="outline"
                  >
                    <AlertTriangleIcon aria-hidden="true" className="size-3" />
                    {inboxT("attentionTimeout")}
                  </Badge>
                )}
                <AssignmentPill assignedUserName={assigneeName} />
                {!assigneeId && (
                  <span className={UNASSIGNED_PILL_CLASS}>
                    <UserRoundXIcon className="size-3" />
                    {inboxT("unassigned")}
                  </span>
                )}
              </div>
              <span className="flex shrink-0 items-center gap-1 font-medium text-[#525259] text-xs dark:text-gray-300">
                <MessageSquareIcon
                  aria-hidden="true"
                  className={cn(
                    "size-3.5",
                    !isUnread && "fill-[#0ea5e9] text-[#0ea5e9]",
                  )}
                />
                {conversation.messageCount}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
