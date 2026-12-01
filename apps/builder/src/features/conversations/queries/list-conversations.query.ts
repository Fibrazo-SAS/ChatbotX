"use server"

import {
  attentionQueueService,
  conversationService,
  sysbrazoClientMultimediaService,
} from "@chatbotx.io/business"
import { resolveAdReferral } from "@chatbotx.io/business/ads-conversion/channel-fields"
import { notFoundException } from "@chatbotx.io/business/errors"
import { createMessageRepository } from "@chatbotx.io/database/repositories"
import type { ContactInboxModel, InboxModel } from "@chatbotx.io/database/types"
import { zodBigintAsString } from "@chatbotx.io/utils"
import { endOfHour } from "date-fns"
import z from "zod"
import {
  canAccessContactsSection,
  canViewContactEmailAndPhone,
  getAssignedContactsUserId,
} from "@/features/contacts/permissions"
import type { ListConversationsRequest } from "@/features/conversations/schema/query"
import {
  assertCurrentUserCanAccessChatbot,
  getCurrentUserAndTargetWorkspace,
} from "@/lib/auth/utils"
import { decodeCursor, encodeCursor } from "@/lib/pagination"
import type {
  ConversationContactInboxResource,
  ConversationFilterSummaryResource,
  FindConversationRequest,
  FindConversationResponse,
  ListConversationsResponse,
} from "../schema/resource"
import { resolveAttentionTimeoutSeconds } from "./attention-timeout"
import {
  buildConversationFilterSummaryWheres,
  buildConversationWhere,
} from "./build-conversation-where"
import { resolveLastMessageSinceTime } from "./last-message-window"
import { resolveConversationCountryCode } from "./resolve-conversation-country"

const DEFAULT_PER_PAGE = 20

// Shared by BOTH conversation query paths (`listConversations` and
// `findConversation`) so a raw `contactInbox.referral` — an arbitrary webhook
// payload — never reaches the oRPC response and both paths produce the exact
// same `conversationContactInboxResource` shape (output validation requires
// this). `referral` is destructured out (never spread) so it cannot leak
// even transiently in the mapped object.
const mapConversationContactInboxes = (
  contactInboxes: readonly (ContactInboxModel & { inbox: InboxModel })[],
): ConversationContactInboxResource[] =>
  contactInboxes.map(({ referral, ...rest }) => ({
    ...rest,
    adReferral: resolveAdReferral(referral),
  }))

const conversationCursorSchema = z.object({
  lastActivityAt: z.coerce.date().nullable(),
  id: zodBigintAsString(),
})
type ConversationCursor = z.infer<typeof conversationCursorSchema>

const mapSysbrazoTicketStatus = (
  context:
    | {
        expiresAt: Date
        hasMassiveIncident: boolean
        hasOpenTicket: boolean
        openTicketCount: number
        openTicketDisplayIds: string[]
        ticketStatusCheckedAt: Date | null
        ticketStatusVerified: boolean
      }
    | null
    | undefined,
  at = new Date(),
) =>
  context && context.expiresAt > at
    ? {
        hasMassiveIncident: context.hasMassiveIncident,
        hasOpenTicket: context.hasOpenTicket,
        openTicketCount: context.openTicketCount,
        openTicketDisplayIds: context.openTicketDisplayIds,
        ticketStatusCheckedAt: context.ticketStatusCheckedAt,
        ticketStatusVerified: context.ticketStatusVerified,
      }
    : null

export const listConversations = async (
  data: ListConversationsRequest,
  conversationIds?: string[],
): Promise<ListConversationsResponse> => {
  const { workspaceId, ...input } = data
  await assertCurrentUserCanAccessChatbot(workspaceId)

  const limit = conversationIds
    ? conversationIds.length
    : (input.perPage ?? DEFAULT_PER_PAGE)
  const cursor =
    !conversationIds && input.cursor
      ? decodeCursor(input.cursor, conversationCursorSchema)
      : null

  // Inbox keyword search must not become an email/phone oracle for agents who
  // lack the emailAndPhone permission — resolve visibility from the member's
  // permissions (independent of Contacts-section access) and thread it through.
  const userAndWorkspace = await getCurrentUserAndTargetWorkspace(workspaceId)
  const includeEmailAndPhone = userAndWorkspace
    ? canViewContactEmailAndPhone(
        userAndWorkspace.targetWorkspaceMember.permissions,
      )
    : false

  const whereOptions = {
    includeEmailAndPhone,
    currentUserId: userAndWorkspace?.user.id,
    includeUnassignedPostponed: Boolean(
      userAndWorkspace &&
        canAccessContactsSection(
          userAndWorkspace.targetWorkspaceMember.permissions,
        ) &&
        !getAssignedContactsUserId({
          permissions: userAndWorkspace.targetWorkspaceMember.permissions,
          userId: userAndWorkspace.user.id,
        }),
    ),
    now: new Date(),
  }
  const filterWhere = buildConversationWhere(
    workspaceId,
    input,
    cursor,
    whereOptions,
  )
  const where = conversationIds
    ? { AND: [filterWhere, { id: { in: conversationIds } }] }
    : filterWhere
  const summaryWheres = buildConversationFilterSummaryWheres(
    workspaceId,
    input,
    whereOptions,
  )

  const [conversations, summary, attentionQueues] = await Promise.all([
    conversationService.findManyQuery({
      where,
      orderBy: (table, { sql: orderSql, desc }) => [
        orderSql`${table.lastActivityAt} IS NULL`,
        desc(table.lastActivityAt),
        desc(table.id),
      ],
      limit: limit + 1,
      with: {
        contact: true,
        contactInboxes: { with: { inbox: true } },
        assignedUser: true,
        assignedInboxTeam: true,
        sysbrazoClientContext: true,
      },
    }),
    conversationService.getFilterSummary({ workspaceId, ...summaryWheres }),
    attentionQueueService.list({ workspaceId }),
  ])

  const hasMore = conversations.length > limit
  const page = hasMore ? conversations.slice(0, limit) : conversations

  // ── Shard-aware message lookups (parallelized) ──────────────────────────
  const messageRepository = await createMessageRepository()
  const [lastMessagesResults, messageCounts] = await Promise.all([
    Promise.all(
      page.map((c) => {
        // Anchor on this conversation's own lastActivityAt, not a contactInbox's
        // lastMessageAt — a contact's ContactInbox is shared across their DM and
        // every comment-thread conversation, so its lastMessageAt reflects
        // whichever of those was most recently active, not this specific one.
        // Using the wrong (later) anchor excludes this conversation's real last
        // message from the sharded time window, returning an empty preview.
        // Don't bail when lastActivityAt is missing: historical imports populate
        // messages but never set it, so bailing hid the last-message preview.
        // resolveLastMessageSinceTime falls back to a full-history scan instead.
        return messageRepository.findLastByConversation(c.id, {
          attachmentCountOnly: true,
          limit: 1,
          sinceTime: resolveLastMessageSinceTime(c.lastActivityAt),
          workspaceId,
        })
      }),
    ),
    messageRepository.countByConversationIds({
      conversationIds: page.map((conversation) => conversation.id),
      workspaceId,
    }),
  ])

  const lastMessagesByConversationId = new Map(
    page.map((c, index) => [c.id, lastMessagesResults[index]?.[0] ?? null]),
  )

  // ── Build cursor pagination response ────────────────────────────────────
  const lastItem = page.at(-1)
  const nextCursor =
    hasMore && lastItem
      ? encodeCursor({
          lastActivityAt: lastItem.lastActivityAt,
          id: lastItem.id,
        } satisfies ConversationCursor)
      : null

  const prevCursor = cursor
    ? encodeCursor({
        lastActivityAt: page[0]?.lastActivityAt ?? new Date(),
        id: page[0]?.id ?? "0",
      } satisfies ConversationCursor)
    : null

  return {
    data: page.map((c) => {
      const lastMessage = lastMessagesByConversationId.get(c.id)
      return {
        ...c,
        contact: c.contact ?? null,
        contactInboxes: mapConversationContactInboxes(c.contactInboxes),
        assignedUser: c.assignedUser ?? null,
        assignedInboxTeam: c.assignedInboxTeam ?? null,
        messageCount: messageCounts[c.id] ?? 0,
        countryCode: resolveConversationCountryCode(c.contact),
        sysbrazoTicketStatus: mapSysbrazoTicketStatus(
          c.sysbrazoClientContext,
          whereOptions.now,
        ),
        attentionTimeoutSeconds: resolveAttentionTimeoutSeconds({
          queues: attentionQueues,
          assignedUserId: c.assignedUserId,
          assignedInboxTeamId: c.assignedInboxTeamId,
          humanAttentionQueueTeamId: c.humanAttentionQueueTeamId,
          lastMessageSenderType: lastMessage?.senderType,
        }),
        messages: lastMessage ? [lastMessage] : [],
      }
    }),
    nextCursor,
    prevCursor,
    summary,
  }
}

// ── Filter summary ───────────────────────────────────────────────────────────

// Realtime refresh path: returns only the aggregate counts for the current
// filters so the inbox summary can stay current without reloading the page
// (which would move rows under the agent's cursor).
export const getConversationFilterSummary = async (
  data: ListConversationsRequest,
): Promise<ConversationFilterSummaryResource> => {
  const { workspaceId, ...input } = data
  await assertCurrentUserCanAccessChatbot(workspaceId)

  const userAndWorkspace = await getCurrentUserAndTargetWorkspace(workspaceId)
  const includeEmailAndPhone = userAndWorkspace
    ? canViewContactEmailAndPhone(
        userAndWorkspace.targetWorkspaceMember.permissions,
      )
    : false
  const whereOptions = {
    includeEmailAndPhone,
    currentUserId: userAndWorkspace?.user.id,
    includeUnassignedPostponed: Boolean(
      userAndWorkspace &&
        canAccessContactsSection(
          userAndWorkspace.targetWorkspaceMember.permissions,
        ) &&
        !getAssignedContactsUserId({
          permissions: userAndWorkspace.targetWorkspaceMember.permissions,
          userId: userAndWorkspace.user.id,
        }),
    ),
    now: new Date(),
  }

  return conversationService.getFilterSummary({
    workspaceId,
    ...buildConversationFilterSummaryWheres(workspaceId, input, whereOptions),
  })
}

// ── Find single conversation ──────────────────────────────────────────────────

export const findConversation = async (
  input: FindConversationRequest,
): Promise<FindConversationResponse> => {
  await assertCurrentUserCanAccessChatbot(input.workspaceId)

  const conversation = await conversationService.findWithFullRelations({
    where: input,
  })
  if (!conversation) {
    throw notFoundException("Conversation not found")
  }

  const messageRepository = await createMessageRepository()
  const [lastMessages, messageCounts, sysbrazoClientContext, attentionQueues] =
    await Promise.all([
      messageRepository.findLastByConversation(conversation.id, {
        attachmentCountOnly: true,
        messageTypes: ["incoming", "outgoing"],
        limit: 1,
        // Anchor on this conversation's own lastActivityAt — see the comment in
        // listConversations() above for why contactInbox.lastMessageAt is wrong
        // here (shared across a contact's DM and every comment-thread conversation).
        // Falls back to a full-history scan when lastActivityAt is unset (historical
        // imports), so opening an imported conversation still shows its messages.
        sinceTime: resolveLastMessageSinceTime(
          conversation.lastActivityAt,
          endOfHour,
        ),
        workspaceId: input.workspaceId,
      }),
      messageRepository.countByConversationIds({
        conversationIds: [conversation.id],
        workspaceId: input.workspaceId,
      }),
      sysbrazoClientMultimediaService.findActiveContext({
        workspaceId: input.workspaceId,
        conversationId: conversation.id,
      }),
      attentionQueueService.list({ workspaceId: input.workspaceId }),
    ])
  const lastMessage = lastMessages[0]

  return {
    data: {
      ...conversation,
      contactInboxes: mapConversationContactInboxes(
        conversation.contactInboxes,
      ),
      messageCount: messageCounts[conversation.id] ?? 0,
      countryCode: resolveConversationCountryCode(conversation.contact),
      sysbrazoTicketStatus: mapSysbrazoTicketStatus(sysbrazoClientContext),
      attentionTimeoutSeconds: resolveAttentionTimeoutSeconds({
        queues: attentionQueues,
        assignedUserId: conversation.assignedUserId,
        assignedInboxTeamId: conversation.assignedInboxTeamId,
        humanAttentionQueueTeamId: conversation.humanAttentionQueueTeamId,
        lastMessageSenderType: lastMessage?.senderType,
      }),
      messages: lastMessages.length > 0 ? [lastMessages[0]] : [],
    },
  }
}
