import { sql } from "@chatbotx.io/database/client"
import { channelTypes } from "@chatbotx.io/database/partials"
import {
  applyContactFilter,
  buildSmartKeywordWhere,
  parseConversationAssigneeValues,
  pruneEmailPhoneFilterConditions,
  UNASSIGNED_ASSIGNEE_VALUE,
} from "@chatbotx.io/database/queries"
import { endOfDay, startOfDay, subDays } from "date-fns"
import type {
  ConversationCreatedAtRange,
  ListConversationsRequest,
} from "@/features/conversations/schema/query"

type ConversationCursor = {
  lastActivityAt: Date | null
  id: string
}

export const conversationTicketFilterNames = [
  "unread",
  "mine",
  "unassigned",
  "postponed",
  "openSysbrazoTicket",
  "massiveSysbrazoIncident",
  "channels",
  "assignee",
  "queue",
  "whatsappInbox",
  "createdAt",
] as const

type ConversationTicketFilterName =
  (typeof conversationTicketFilterNames)[number]

export type BuildConversationWhereOptions = {
  includeEmailAndPhone?: boolean
  currentUserId?: string
  includeUnassignedPostponed?: boolean
  now?: Date
  omitTicketFilters?: readonly ConversationTicketFilterName[]
}

type QueryWhere = Record<string, unknown>

const isQueryWhere = (value: unknown): value is QueryWhere =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const hasWhereParts = (where: QueryWhere): boolean =>
  Object.keys(where).length > 0

const getAndParts = (where: QueryWhere): QueryWhere[] => {
  if (Object.keys(where).length === 1 && Array.isArray(where.AND)) {
    return where.AND.filter(isQueryWhere)
  }

  return [where]
}

const addContactWhere = (where: QueryWhere, contactWhere: QueryWhere): void => {
  if (!hasWhereParts(contactWhere)) {
    return
  }

  const currentContactWhere = isQueryWhere(where.contact)
    ? where.contact
    : undefined
  if (!(currentContactWhere && hasWhereParts(currentContactWhere))) {
    where.contact = contactWhere
    return
  }

  where.contact = {
    AND: [...getAndParts(currentContactWhere), ...getAndParts(contactWhere)],
  }
}

const addWhereClause = (where: QueryWhere, clause: QueryWhere): void => {
  const currentAnd = Array.isArray(where.AND)
    ? where.AND.filter(isQueryWhere)
    : []

  where.AND = [...currentAnd, clause]
}

const shouldOmitTicketFilter = (
  options: BuildConversationWhereOptions,
  filter: ConversationTicketFilterName,
): boolean => options.omitTicketFilters?.includes(filter) ?? false

const assignedWhere = (assignedId: string): QueryWhere | undefined => {
  const assignedSelection = parseConversationAssigneeValues([assignedId])

  if (assignedId === UNASSIGNED_ASSIGNEE_VALUE) {
    return {
      assignedUserId: { isNull: true },
      assignedInboxTeamId: { isNull: true },
    }
  }
  if (assignedSelection.userIds[0]) {
    return { assignedUserId: assignedSelection.userIds[0] }
  }
  if (assignedSelection.inboxTeamIds[0]) {
    return { assignedInboxTeamId: assignedSelection.inboxTeamIds[0] }
  }
}

export const resolveConversationCreatedAtRange = (
  range: ConversationCreatedAtRange | undefined,
  now = new Date(),
): { from: Date; to: Date } | null => {
  if (!range) {
    return null
  }

  const today = startOfDay(now)

  switch (range.preset) {
    case "today":
      return { from: today, to: endOfDay(now) }
    case "yesterday": {
      const yesterday = subDays(today, 1)
      return { from: yesterday, to: endOfDay(yesterday) }
    }
    case "last7Days":
      return { from: subDays(today, 6), to: endOfDay(now) }
    case "last30Days":
      return { from: subDays(today, 29), to: endOfDay(now) }
    case "custom":
      return range.from && range.to
        ? { from: startOfDay(range.from), to: endOfDay(range.to) }
        : null
    default:
      return null
  }
}

export function buildConversationWhere(
  workspaceId: string,
  input: Omit<ListConversationsRequest, "workspaceId">,
  cursor: ConversationCursor | null,
  options: BuildConversationWhereOptions = {},
): QueryWhere {
  const tags = input.tags ?? []
  const isArchiveView = tags.includes("archived")

  const where: Record<string, unknown> = {
    workspaceId,
  }

  if (!isArchiveView) {
    where.archivedAt = { isNull: true }
  }

  if (!tags.includes("blocked")) {
    where.contact = { blockedAt: { isNull: true } }
  }

  // ── postponed ─────────────────────────────────────────────────────────────
  // The postponed view shows the advisor's and, when permitted, unassigned chats.
  // Every other view hides them; a due postpone behaves as active even before
  // the cleanup cron clears the column.
  const now = options.now ?? new Date()
  if (input.postponedOnly && !shouldOmitTicketFilter(options, "postponed")) {
    addWhereClause(where, { postponedUntil: { gt: now } })
    let assignmentWhere: QueryWhere = { id: { in: [] } }
    if (options.currentUserId) {
      assignmentWhere = options.includeUnassignedPostponed
        ? {
            OR: [
              { assignedUserId: options.currentUserId },
              {
                assignedUserId: { isNull: true },
                assignedInboxTeamId: { isNull: true },
              },
            ],
          }
        : { assignedUserId: options.currentUserId }
    }
    addWhereClause(where, assignmentWhere)
  } else {
    addWhereClause(where, {
      OR: [
        { postponedUntil: { isNull: true } },
        { postponedUntil: { lte: now } },
      ],
    })
  }

  // ── Cursor condition ──────────────────────────────────────────────────────
  if (cursor) {
    where.OR = cursor.lastActivityAt
      ? [
          { lastActivityAt: { lt: cursor.lastActivityAt } },
          { lastActivityAt: { isNull: true } },
          {
            lastActivityAt: cursor.lastActivityAt,
            id: { lt: cursor.id },
          },
        ]
      : [
          {
            lastActivityAt: { isNull: true },
            id: { lt: cursor.id },
          },
        ]
  }

  // ── botCategory ──────────────────────────────────────────────────────────
  if (input.botCategory) {
    if (input.botCategory === "bot") {
      where.botEnabled = true
    } else if (input.botCategory === "human") {
      where.botEnabled = false
    }
  }

  // ── botEnabled (explicit boolean override) ───────────────────────────────
  if (input.botEnabled !== null && input.botEnabled !== undefined) {
    where.botEnabled = input.botEnabled
  }

  // ── assignedId ───────────────────────────────────────────────────────────
  if (input.assignedId !== null && input.assignedId !== undefined) {
    const legacyAssignedWhere = assignedWhere(input.assignedId)
    if (legacyAssignedWhere) {
      Object.assign(where, legacyAssignedWhere)
    }
  }

  if (input.assigneeId && !shouldOmitTicketFilter(options, "assignee")) {
    const ticketAssignedWhere = assignedWhere(input.assigneeId)
    if (ticketAssignedWhere) {
      addWhereClause(where, ticketAssignedWhere)
    }
  }

  if (input.queueId && !shouldOmitTicketFilter(options, "queue")) {
    addWhereClause(where, { assignedInboxTeamId: input.queueId })
  }

  // ── whatsappInboxId (the WhatsApp line/phone number) ─────────────────────
  // Mirrors the channel predicate: `ContactInbox` is owned by the contact, so
  // this matches conversations of contacts that reached the workspace through
  // that line. It is the same precision the existing channel filter already
  // has; a conversation-level inbox column does not exist.
  if (
    input.whatsappInboxId &&
    !shouldOmitTicketFilter(options, "whatsappInbox")
  ) {
    addWhereClause(where, {
      contactInboxes: {
        channel: channelTypes.enum.whatsapp,
        inboxId: input.whatsappInboxId,
      },
    })
  }

  if (input.mineOnly && !shouldOmitTicketFilter(options, "mine")) {
    addWhereClause(
      where,
      options.currentUserId
        ? { assignedUserId: options.currentUserId }
        : { id: { in: [] } },
    )
  }

  if (input.unassignedOnly && !shouldOmitTicketFilter(options, "unassigned")) {
    addWhereClause(where, {
      assignedUserId: { isNull: true },
      assignedInboxTeamId: { isNull: true },
    })
  }

  const activeSysbrazoContext = {
    expiresAt: { gt: options.now ?? new Date() },
    ticketStatusVerified: true,
  }
  if (
    input.hasOpenSysbrazoTicket &&
    !shouldOmitTicketFilter(options, "openSysbrazoTicket")
  ) {
    addWhereClause(where, {
      sysbrazoClientContext: {
        ...activeSysbrazoContext,
        hasOpenTicket: true,
      },
    })
  }
  if (
    input.hasMassiveSysbrazoIncident &&
    !shouldOmitTicketFilter(options, "massiveSysbrazoIncident")
  ) {
    addWhereClause(where, {
      sysbrazoClientContext: {
        ...activeSysbrazoContext,
        hasMassiveIncident: true,
      },
    })
  }

  // ── channel (via contactInboxes relation) ────────────────────────────────
  // "omnichannel" is a UI-only sentinel meaning "no channel restriction" —
  // it is never a real value stored on contactInboxes.channel.
  if (input.channel && input.channel !== channelTypes.enum.omnichannel) {
    where.contactInboxes = { channel: input.channel }
  }
  const ticketChannels = input.channels?.filter(
    (channel) => channel !== channelTypes.enum.omnichannel,
  )
  if (ticketChannels?.length && !shouldOmitTicketFilter(options, "channels")) {
    addWhereClause(where, {
      contactInboxes: { channel: { in: ticketChannels } },
    })
  }

  const createdAtRange = resolveConversationCreatedAtRange(
    input.createdAtRange,
    options.now,
  )
  if (createdAtRange && !shouldOmitTicketFilter(options, "createdAt")) {
    where.createdAt = { gte: createdAtRange.from, lte: createdAtRange.to }
  }

  // ── keyword (smart contact search, including sourceId) ───────────────────
  if (input.keyword) {
    addContactWhere(
      where,
      buildSmartKeywordWhere(input.keyword, {
        includeEmailAndPhone: options.includeEmailAndPhone !== false,
      }),
    )
  }

  // ── tags ──────────────────────────────────────────────────────────────────
  if (tags.includes("noAdminReply")) {
    where.contactRepliedAt = { gt: sql`"adminRepliedAt"` }
  }
  if (
    tags.includes("unread") ||
    (input.unreadOnly && !shouldOmitTicketFilter(options, "unread"))
  ) {
    addWhereClause(where, {
      OR: [
        {
          agentLastReadAt: { isNull: true },
          lastActivityAt: { isNotNull: true },
        },
        { lastActivityAt: { gt: sql`"agentLastReadAt"` } },
      ],
    })
  }
  if (tags.includes("followUp")) {
    where.followed = true
  }
  if (tags.includes("archived")) {
    where.archivedAt = { isNotNull: true }
  }
  if (tags.includes("blocked")) {
    addContactWhere(where, { blockedAt: { isNotNull: true } })
  }

  // ── contactFilter (complex filter builder) ───────────────────────────────
  const contactFilter = pruneEmailPhoneFilterConditions(
    input.contactFilter,
    options.includeEmailAndPhone !== false,
  )
  if (contactFilter) {
    const contactFilterWhere = applyContactFilter(contactFilter, workspaceId)
    if (Object.keys(contactFilterWhere).length > 0) {
      addContactWhere(where, contactFilterWhere)
    }
  }

  return where
}

export const buildConversationFilterSummaryWheres = (
  workspaceId: string,
  input: Omit<ListConversationsRequest, "workspaceId">,
  options: Omit<BuildConversationWhereOptions, "omitTicketFilters"> = {},
) => {
  const build = (
    overrides: Partial<Omit<ListConversationsRequest, "workspaceId">> = {},
    omitTicketFilters: readonly ConversationTicketFilterName[] = [],
  ) =>
    buildConversationWhere(workspaceId, { ...input, ...overrides }, null, {
      ...options,
      omitTicketFilters,
    })

  return {
    baseWhere: build({}, conversationTicketFilterNames),
    filteredWhere: build(),
    unreadWhere: build({ unreadOnly: true }),
    mineWhere: build({ mineOnly: true }),
    unassignedWhere: build({ unassignedOnly: true }),
    postponedWhere: build({ postponedOnly: true }),
    openSysbrazoTicketWhere: build({ hasOpenSysbrazoTicket: true }),
    massiveSysbrazoIncidentWhere: build({ hasMassiveSysbrazoIncident: true }),
    channelWhere: build({}, ["channels"]),
    assigneeWhere: build({}, ["assignee"]),
  }
}
