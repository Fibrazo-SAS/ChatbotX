import type { ChannelType } from "@chatbotx.io/database/partials"
import type { ConversationCreatedAtRange } from "../schema/query"

// Exhaustive maps (not switch statements) so a new `ChannelType` or date preset
// fails to compile here instead of rendering an untranslated label. Keys are
// resolved against the `conversationInbox` namespace.
export const inboxChannelLabelKey = {
  omnichannel: "channels.all",
  webchat: "channels.portal",
  messenger: "channels.messenger",
  whatsapp: "channels.whatsapp",
  zalo: "channels.zalo",
  smtp: "channels.email",
  telegram: "channels.telegram",
  instagram: "channels.instagram",
  tiktok: "channels.tiktok",
  api: "channels.api",
} as const satisfies Record<ChannelType, string>

export const inboxDateRangeLabelKey = {
  today: "dates.today",
  yesterday: "dates.yesterday",
  last7Days: "dates.last7Days",
  last30Days: "dates.last30Days",
  custom: "dates.custom",
} as const satisfies Record<ConversationCreatedAtRange["preset"], string>

// Status tags live under the root namespace (`condition.fields.*`) because they
// predate this feature and are shared with the contact-filter labels.
export const inboxStatusTags = [
  "archived",
  "noAdminReply",
  "followUp",
  "blocked",
] as const

export type InboxStatusTag = (typeof inboxStatusTags)[number]

export const inboxStatusTagLabelKey = {
  archived: "condition.fields.archived",
  noAdminReply: "condition.fields.noAdminReply",
  followUp: "condition.fields.followUp",
  blocked: "condition.fields.blocked",
  unread: "condition.fields.unread",
} as const satisfies Record<InboxStatusTag | "unread", string>
