import {
  and,
  type DatabaseClient,
  db,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  resolveRelationsFilter,
  sql,
} from "@chatbotx.io/database/client"
import {
  type ChannelType,
  type ConversationAttributes,
  dmConversationUsesSourceId,
} from "@chatbotx.io/database/partials"
import {
  contactInboxModel,
  conversationModel,
} from "@chatbotx.io/database/schema"
import type {
  AttachmentModel,
  ContactCustomFieldModel,
  ContactInboxModel,
  ContactModel,
  ContactNoteModel,
  ContactsOnSequenceModel,
  ConversationModel,
  ConversationSysbrazoClientContextModel,
  InboxModel,
  InboxTeamModel,
  MessageModel,
  SequenceModel,
  TagModel,
  UserModel,
} from "@chatbotx.io/database/types"
import { emit } from "@chatbotx.io/event-bus"
import {
  emitConversationArchived,
  emitConversationAssigned,
  emitConversationFollowUp,
  emitConversationTransferredToBot,
  emitConversationTransferredToHuman,
  emitConversationUnassigned,
} from "@chatbotx.io/events"
import {
  type RealtimeEventConversationAssigned,
  type RealtimeEventConversationUpdatedChanges,
  RealtimeEventType,
} from "@chatbotx.io/partysocket-config"
import { withCache } from "@chatbotx.io/redis"
import { createId } from "@chatbotx.io/utils"
import {
  ChatJobAction,
  chatQueue,
  NotificationJobAction,
  notificationQueue,
} from "@chatbotx.io/worker-config"
import { BaseService } from "../base.service"
import { contactInboxService } from "../contact-inbox/service"
import { notFoundException } from "../errors"
import { logger } from "../logger"
import {
  listTransferAdvisors,
  postponeConversationForAdvisor,
  reactivateConversationForAdvisor,
  transitionAdvisorAssignment,
} from "./advisor-assignment"
import {
  buildHumanAttentionWaitingWhere,
  type HumanAttentionWaitingQuery,
} from "./human-attention"

export const BOT_DISABLE_DURATION_MS = 24 * 60 * 60 * 1000

export type TriggerContext = {
  triggerSource: string
  triggerHandler: string
  triggerType: string
}

// ─── Relation type system ──────────────────────────────────────────────────────

type ContactWithFullRelations = ContactModel & {
  contactsOnSequences: (ContactsOnSequenceModel & { sequence: SequenceModel })[]
  contactNotes: ContactNoteModel[]
  contactCustomFields: ContactCustomFieldModel[]
  tags: TagModel[]
}

type ConversationRelationMap = {
  contact: ContactModel | null
  contactInboxes: (ContactInboxModel & { inbox: InboxModel })[]
  assignedUser: UserModel | null
  assignedInboxTeam: InboxTeamModel | null
  messages: MessageModel[]
  attachments: AttachmentModel[]
  sysbrazoClientContext: ConversationSysbrazoClientContextModel | null
}

type ConversationWithConfig = Partial<
  Record<keyof ConversationRelationMap, true | object>
>

type ConversationWithRelations<W extends ConversationWithConfig> =
  ConversationModel & {
    [K in Extract<
      keyof W,
      keyof ConversationRelationMap
    >]: ConversationRelationMap[K]
  }

export type ConversationWithFullRelations = ConversationModel & {
  contact: ContactWithFullRelations | null
  contactInboxes: (ContactInboxModel & { inbox: InboxModel })[]
  messages: MessageModel[]
  assignedUser: UserModel | null
  assignedInboxTeam: InboxTeamModel | null
}

// ─── Service ───────────────────────────────────────────────────────────────────

type FindByProps = {
  id: string
  contactId: string
  workspaceId: string
}

export type ConversationWithContactInboxes = ConversationModel & {
  contactInboxes: ContactInboxModel[]
}

type ConversationQueryWhere = Record<string, unknown>

export type ConversationFilterSummary = {
  assigneeInboxTeams: Array<{ count: number; id: string }>
  assigneeUsers: Array<{ count: number; id: string }>
  channels: Array<{ channel: ChannelType; count: number }>
  direct: {
    massiveSysbrazoIncident: number
    mine: number
    openSysbrazoTicket: number
    postponed: number
    unassigned: number
    unread: number
  }
  filteredTotal: number
  total: number
}

class ConversationService extends BaseService {
  protected readonly cachePrefix: string = "conversations"

  // ─── Reads (cached) ──────────────────────────────────────────────────────

  async findByUncached(props: {
    tx?: DatabaseClient
    where: Partial<FindByProps>
  }): Promise<ConversationModel | undefined> {
    const { tx = db, where } = props
    return await tx.query.conversationModel.findFirst({
      where,
    })
  }

  async findDMByContact(props: {
    workspaceId: string
    contactId: string
    channel?: ChannelType | null
    tx?: DatabaseClient
  }): Promise<ConversationModel | undefined> {
    const { tx = db, workspaceId, contactId, channel } = props
    // Read receipts always target the DM conversation (sourceId IS NULL). Only
    // TikTok and Facebook comment conversations have a non-null sourceId.
    const usesSourceId = dmConversationUsesSourceId(channel)
    return await tx.query.conversationModel.findFirst({
      where: {
        workspaceId,
        contactId,
        sourceId: usesSourceId ? { isNotNull: true } : { isNull: true },
      },
    })
  }

  async findDMByContactIds(props: {
    workspaceId: string
    contactIds: string[]
    channel?: ChannelType | null
    tx?: DatabaseClient
  }): Promise<ConversationModel[]> {
    const { tx = db, workspaceId, contactIds, channel } = props
    const uniqueContactIds = Array.from(new Set(contactIds))
    if (uniqueContactIds.length === 0) {
      return []
    }

    // Most channels store the DM conversation with a null sourceId. TikTok is
    // the outlier: its DM is keyed by the channel's conversation_id held in
    // sourceId, so it must be resolved with sourceId IS NOT NULL.
    const usesSourceId = dmConversationUsesSourceId(channel)

    const conversations = await tx.query.conversationModel.findMany({
      where: {
        workspaceId,
        contactId: { in: uniqueContactIds },
        sourceId: usesSourceId ? { isNotNull: true } : { isNull: true },
      },
    })

    // Both DM paths return at most one conversation per contact: the null-sourceId
    // path via the Conversation_contactId_dm_key unique index, and TikTok's
    // non-null path because a TikTok contact has a single conversation.
    return conversations
  }

  async updateChallenge(props: {
    workspaceId: string
    conversationId: string
    challenge: ConversationAttributes["challenge"] | undefined
  }): Promise<void> {
    const additionalAttributes =
      props.challenge === undefined
        ? sql`${conversationModel.additionalAttributes} - 'challenge'`
        : sql`jsonb_set(COALESCE(${conversationModel.additionalAttributes}, '{}'::jsonb), '{challenge}', ${JSON.stringify(props.challenge)}::jsonb, true)`

    const [row] = await db
      .update(conversationModel)
      .set({
        additionalAttributes,
      })
      .where(
        and(
          eq(conversationModel.id, props.conversationId),
          eq(conversationModel.workspaceId, props.workspaceId),
        ),
      )
      .returning({ id: conversationModel.id })
    if (!row) {
      throw notFoundException("Conversation not found")
    }
  }

  /**
   * Atomic compare-and-clear claim on the conversation's `challenge` jsonb
   * attribute. Used by webview-submission handlers (e.g. getUserData's
   * date/datetime picker) to guard against double-submit / stale-token
   * replay: two concurrent submissions racing to clear the same challenge
   * must not both "win" — only the row matching the current stepId AND
   * challengeId is cleared, and only one caller can ever observe a returned
   * row for a given challengeId. See `.agents/skills/reliability-concurrency`.
   */
  async consumeChallenge(props: {
    workspaceId: string
    conversationId: string
    stepId: string
    challengeId: string
  }): Promise<boolean> {
    const { workspaceId, conversationId, stepId, challengeId } = props
    const rows = await db
      .update(conversationModel)
      .set({
        additionalAttributes: sql`${conversationModel.additionalAttributes} - 'challenge'`,
      })
      .where(
        and(
          eq(conversationModel.id, conversationId),
          eq(conversationModel.workspaceId, workspaceId),
          sql`${conversationModel.additionalAttributes}->'challenge'->'data'->>'stepId' = ${stepId}`,
          sql`${conversationModel.additionalAttributes}->'challenge'->'data'->>'challengeId' = ${challengeId}`,
        ),
      )
      .returning({ id: conversationModel.id })

    return rows.length > 0
  }

  /**
   * Compensating write for a failed post-claim side effect: puts a consumed
   * challenge back so the contact can retry, but ONLY while no challenge
   * exists on the conversation. Unconditional restore could overwrite a
   * newer challenge started between the claim and the restore, silently
   * invalidating that newer cycle's token. Returns false when a challenge
   * already exists (restore skipped).
   */
  async restoreChallengeIfAbsent(props: {
    workspaceId: string
    conversationId: string
    challenge: NonNullable<ConversationAttributes["challenge"]>
  }): Promise<boolean> {
    const rows = await db
      .update(conversationModel)
      .set({
        additionalAttributes: sql`jsonb_set(COALESCE(${conversationModel.additionalAttributes}, '{}'::jsonb), '{challenge}', ${JSON.stringify(props.challenge)}::jsonb, true)`,
      })
      .where(
        and(
          eq(conversationModel.id, props.conversationId),
          eq(conversationModel.workspaceId, props.workspaceId),
          sql`(${conversationModel.additionalAttributes} IS NULL OR NOT jsonb_exists(${conversationModel.additionalAttributes}, 'challenge'))`,
        ),
      )
      .returning({ id: conversationModel.id })

    return rows.length > 0
  }

  async findByContactWithInboxes(props: {
    contactId: string
    workspaceId: string
    tx?: DatabaseClient
  }): Promise<ConversationWithContactInboxes | undefined> {
    const { tx = db, contactId, workspaceId } = props
    return (await tx.query.conversationModel.findFirst({
      where: { contactId, workspaceId },
      with: { contactInboxes: true },
    })) as ConversationWithContactInboxes | undefined
  }

  async findLatestByContact(props: {
    contactId: string
    tx?: DatabaseClient
  }): Promise<ConversationModel | undefined> {
    const { tx = db, contactId } = props
    // A contact can have multiple conversations (DM + comment threads), all
    // sharing the same ContactInbox — order by lastActivityAt so callers get
    // the conversation the contact is actually active in, not an arbitrary one.
    return await tx.query.conversationModel.findFirst({
      where: { contactId },
      orderBy: { lastActivityAt: "desc" },
    })
  }

  async findBy(props: {
    tx?: DatabaseClient
    where: Partial<FindByProps>
  }): Promise<ConversationModel | undefined> {
    const cacheKey = `${this.cachePrefix}:${JSON.stringify(props.where)}`

    return await withCache(
      cacheKey,
      async () => await this.findByUncached(props),
      {
        dynamicTags: (result) => {
          if (result) {
            return [`${this.cachePrefix}:${result.id}`]
          }
        },
      },
    )
  }

  async findByOrFail(props: {
    tx?: DatabaseClient
    where: Partial<FindByProps>
  }): Promise<ConversationModel> {
    const conversation = await this.findBy(props)
    if (!conversation) {
      throw notFoundException("Conversation not found")
    }
    return conversation
  }

  // ─── Reads with dynamic relations ────────────────────────────────────────

  async findManyQuery<W extends ConversationWithConfig>(props: {
    where: Record<string, unknown>
    orderBy?: NonNullable<
      Parameters<typeof db.query.conversationModel.findMany>[0]
    >["orderBy"]
    limit?: number
    with?: W
    tx?: DatabaseClient
  }): Promise<ConversationWithRelations<W>[]> {
    const { where, orderBy, limit, tx = db } = props
    const result = await tx.query.conversationModel.findMany({
      where,
      ...(orderBy ? { orderBy } : {}),
      ...(limit === undefined ? {} : { limit }),
      ...(props.with ? { with: props.with } : {}),
    })
    return result as unknown as ConversationWithRelations<W>[]
  }

  async findHumanAttentionWaiting<W extends ConversationWithConfig>(
    props: HumanAttentionWaitingQuery & {
      orderBy?: NonNullable<
        Parameters<typeof db.query.conversationModel.findMany>[0]
      >["orderBy"]
      limit?: number
      with?: W
      tx?: DatabaseClient
    },
  ): Promise<ConversationWithRelations<W>[]> {
    return await this.findManyQuery({
      ...props,
      where: buildHumanAttentionWaitingWhere(props),
    })
  }

  async countHumanAttentionWaiting(
    props: HumanAttentionWaitingQuery & { tx?: DatabaseClient },
  ): Promise<number> {
    const { tx = db } = props
    return await tx.$count(
      conversationModel,
      resolveRelationsFilter({
        client: tx,
        table: conversationModel,
        tsName: "conversationModel",
        where: buildHumanAttentionWaitingWhere(props),
      }),
    )
  }

  async getFilterSummary(props: {
    assigneeWhere: ConversationQueryWhere
    baseWhere: ConversationQueryWhere
    channelWhere: ConversationQueryWhere
    filteredWhere: ConversationQueryWhere
    massiveSysbrazoIncidentWhere: ConversationQueryWhere
    mineWhere: ConversationQueryWhere
    openSysbrazoTicketWhere: ConversationQueryWhere
    postponedWhere: ConversationQueryWhere
    tx?: DatabaseClient
    unassignedWhere: ConversationQueryWhere
    unreadWhere: ConversationQueryWhere
    workspaceId: string
  }): Promise<ConversationFilterSummary> {
    const { tx = db, workspaceId } = props
    const scopedWhere = (where: ConversationQueryWhere) => ({
      AND: [{ workspaceId }, where],
    })
    // `resolveRelationsFilter` (not a bare `relationsFilterToSQL`) is required:
    // every variant carries relation filters (`contact.blockedAt`,
    // `contactInboxes.channel`), which need the relation metadata it resolves.
    const filterFor = (where: ConversationQueryWhere) =>
      resolveRelationsFilter({
        client: tx,
        table: conversationModel,
        tsName: "conversationModel",
        where: scopedWhere(where),
      })
    const count = (where: ConversationQueryWhere) =>
      tx.$count(conversationModel, filterFor(where))

    const [
      total,
      filteredTotal,
      unread,
      mine,
      unassigned,
      postponed,
      openSysbrazoTicket,
      massiveSysbrazoIncident,
      channelRows,
      assigneeUserRows,
      assigneeInboxTeamRows,
    ] = await Promise.all([
      count(props.baseWhere),
      count(props.filteredWhere),
      count(props.unreadWhere),
      count(props.mineWhere),
      count(props.unassignedWhere),
      count(props.postponedWhere),
      count(props.openSysbrazoTicketWhere),
      count(props.massiveSysbrazoIncidentWhere),
      tx
        .select({
          channel: contactInboxModel.channel,
          count: sql<number>`count(distinct ${conversationModel.id})::int`,
        })
        .from(conversationModel)
        .innerJoin(
          contactInboxModel,
          eq(contactInboxModel.contactId, conversationModel.contactId),
        )
        .where(filterFor(props.channelWhere))
        .groupBy(contactInboxModel.channel),
      tx
        .select({
          count: sql<number>`count(*)::int`,
          id: conversationModel.assignedUserId,
        })
        .from(conversationModel)
        .where(
          and(
            filterFor(props.assigneeWhere),
            isNotNull(conversationModel.assignedUserId),
          ),
        )
        .groupBy(conversationModel.assignedUserId),
      tx
        .select({
          count: sql<number>`count(*)::int`,
          id: conversationModel.assignedInboxTeamId,
        })
        .from(conversationModel)
        .where(
          and(
            filterFor(props.assigneeWhere),
            isNotNull(conversationModel.assignedInboxTeamId),
          ),
        )
        .groupBy(conversationModel.assignedInboxTeamId),
    ])

    return {
      total,
      filteredTotal,
      direct: {
        unread,
        mine,
        unassigned,
        postponed,
        openSysbrazoTicket,
        massiveSysbrazoIncident,
      },
      channels: channelRows.map((row) => ({
        channel: row.channel as ChannelType,
        count: Number(row.count),
      })),
      assigneeUsers: assigneeUserRows.map((row) => ({
        id: row.id as string,
        count: Number(row.count),
      })),
      assigneeInboxTeams: assigneeInboxTeamRows.map((row) => ({
        id: row.id as string,
        count: Number(row.count),
      })),
    }
  }

  async findFirstQuery<W extends ConversationWithConfig>(props: {
    where: Record<string, unknown>
    with?: W
    tx?: DatabaseClient
  }): Promise<ConversationWithRelations<W> | undefined> {
    const { where, tx = db } = props
    const result = await tx.query.conversationModel.findFirst({
      where,
      ...(props.with ? { with: props.with } : {}),
    })
    return result as unknown as ConversationWithRelations<W> | undefined
  }

  async findManyByIds<W extends ConversationWithConfig>(props: {
    workspaceId: string
    ids: string[]
    with?: W
    tx?: DatabaseClient
  }): Promise<ConversationWithRelations<W>[]> {
    const { workspaceId, ids, tx = db } = props
    if (ids.length === 0) {
      return []
    }
    const result = await tx.query.conversationModel.findMany({
      where: { workspaceId, id: { in: ids } },
      ...(props.with ? { with: props.with } : {}),
    })
    return result as unknown as ConversationWithRelations<W>[]
  }

  async findManyByContactIds<W extends ConversationWithConfig>(props: {
    workspaceId: string
    contactIds: string[]
    with?: W
    tx?: DatabaseClient
  }): Promise<ConversationWithRelations<W>[]> {
    const { workspaceId, contactIds, tx = db } = props
    if (contactIds.length === 0) {
      return []
    }
    const result = await tx.query.conversationModel.findMany({
      where: { workspaceId, contactId: { in: contactIds } },
      ...(props.with ? { with: props.with } : {}),
    })
    return result as unknown as ConversationWithRelations<W>[]
  }

  async findWithFullRelations(props: {
    where: Record<string, unknown>
    tx?: DatabaseClient
  }): Promise<ConversationWithFullRelations | undefined> {
    const { where, tx = db } = props
    const result = await tx.query.conversationModel.findFirst({
      where,
      with: {
        contact: {
          with: {
            contactsOnSequences: {
              with: {
                sequence: true,
              },
            },
            contactNotes: true,
            contactCustomFields: true,
            tags: true,
          },
        },
        contactInboxes: { with: { inbox: true } },
        messages: true,
        assignedUser: true,
        assignedInboxTeam: true,
      },
    })
    return result as ConversationWithFullRelations | undefined
  }

  // ─── Writes ──────────────────────────────────────────────────────────────

  async findOrCreate(props: {
    workspaceId: string
    contactId: string
    sourceId: string | null
    tx?: DatabaseClient
  }): Promise<ConversationModel> {
    const { workspaceId, contactId, sourceId, tx = db } = props

    const existing = await tx.query.conversationModel.findFirst({
      where: {
        workspaceId,
        contactId,
        sourceId: sourceId === null ? { isNull: true } : sourceId,
      },
    })
    if (existing) {
      return existing
    }

    const created = await tx
      .insert(conversationModel)
      .values({ id: createId(), workspaceId, contactId, sourceId })
      .returning()
      .then((result) => result[0])
    if (!created) {
      throw new Error("Conversation not found")
    }

    await this.broadcastConversationEvent(workspaceId, {
      eventType: RealtimeEventType.conversationCreated,
      data: created,
    })

    return created
  }

  async updateArchived(props: {
    workspaceId: string
    conversations: { id: string; contactId: string }[]
    archivedAt: Date | null
    userId?: string
    triggerContext: TriggerContext
    tx?: DatabaseClient
  }): Promise<void> {
    const {
      workspaceId,
      conversations,
      archivedAt,
      triggerContext,
      tx = db,
    } = props
    const ids = conversations.map((c) => c.id)
    await tx
      .update(conversationModel)
      .set({ archivedAt })
      .where(
        and(
          eq(conversationModel.workspaceId, workspaceId),
          inArray(conversationModel.id, ids),
        ),
      )
    await this.invalidate({ workspaceId, ids })

    await this.broadcastConversationEvent(workspaceId, {
      eventType: RealtimeEventType.conversationUpdated,
      data: {
        conversationIds: ids,
        changes: { archivedAt: archivedAt?.toISOString() ?? null },
      },
    })

    const eventType = archivedAt
      ? "conversation:archived"
      : "conversation:unarchived"

    if (archivedAt) {
      for (const conv of conversations) {
        await emitConversationArchived(
          workspaceId,
          conv.contactId,
          conv.id,
          props.userId,
        )
      }
    }

    for (const conv of conversations) {
      emit("analytics:dashboard", {
        eventType,
        workspaceId,
        conversationId: conv.id,
        occurredAt: new Date(),
        metadata: { triggerContext },
      })
    }
  }

  async updateAssignment(props: {
    workspaceId: string
    conversations: { id: string; contactId: string }[]
    assignedUserId: string | null
    assignedInboxTeamId: string | null
    assignedBy?: string
    triggerContext: TriggerContext
    tx?: DatabaseClient
  }): Promise<ConversationModel[]> {
    const {
      conversations,
      assignedUserId,
      assignedInboxTeamId,
      tx = db,
    } = props
    const ids = conversations.map((c) => c.id)
    const updated = await tx
      .update(conversationModel)
      .set({
        assignedUserId,
        assignedInboxTeamId,
        postponedUntil: null,
        ...(assignedUserId
          ? {
              humanAttentionWaiting: sql`case when ${conversationModel.humanAttentionWaiting} then false else ${conversationModel.humanAttentionWaiting} end`,
            }
          : {}),
      })
      .where(
        and(
          eq(conversationModel.workspaceId, props.workspaceId),
          inArray(conversationModel.id, ids),
        ),
      )
      .returning()
    if (updated.length > 0) {
      await this.publishAssignment({ ...props, conversations: updated })
    }
    return updated
  }

  listTransferAdvisors(props: { workspaceId: string; excludeUserId: string }) {
    return listTransferAdvisors(props)
  }

  async transferToAdvisor(props: {
    workspaceId: string
    conversationId: string
    actorUserId: string
    recipientUserId: string
  }) {
    const conversation = await transitionAdvisorAssignment({
      ...props,
      kind: "transfer",
    })
    await this.publishAdvisorTransition(
      conversation,
      props.actorUserId,
      "transfer",
    )
    return conversation
  }

  async takeForAdvisor(props: {
    workspaceId: string
    conversationId: string
    actorUserId: string
    expectedAssignedUserId: string | null
    expectedAssignedInboxTeamId: string | null
  }) {
    const conversation = await transitionAdvisorAssignment({
      ...props,
      kind: "take",
    })
    await this.publishAdvisorTransition(conversation, props.actorUserId, "take")
    return conversation
  }

  async releaseForAdvisor(props: {
    workspaceId: string
    conversationId: string
    actorUserId: string
    expectedAssignedUserId: string | null
    expectedAssignedInboxTeamId: string | null
  }) {
    const conversation = await transitionAdvisorAssignment({
      ...props,
      kind: "release",
    })
    await this.publishAdvisorTransition(
      conversation,
      props.actorUserId,
      "release",
    )
    return conversation
  }

  async assignToQueueForAdvisor(props: {
    workspaceId: string
    conversationId: string
    actorUserId: string
    inboxTeamId: string
    expectedAssignedUserId: string | null
    expectedAssignedInboxTeamId: string | null
  }) {
    const conversation = await transitionAdvisorAssignment({
      ...props,
      kind: "queue",
    })
    await this.publishAdvisorTransition(
      conversation,
      props.actorUserId,
      "queue",
    )
    return conversation
  }

  async postponeForAdvisor(props: {
    workspaceId: string
    conversationId: string
    actorUserId: string
    hours: 1 | 4 | 8 | 12
    expectedAssignedUserId: string | null
    expectedAssignedInboxTeamId: string | null
  }) {
    const conversation = await postponeConversationForAdvisor(props)
    try {
      await this.invalidate({
        workspaceId: conversation.workspaceId,
        ids: [conversation.id],
      })
    } catch (err) {
      logger.warn(
        { err, conversationId: conversation.id },
        "postpone cache invalidation failed",
      )
    }
    if (conversation.postponedUntil) {
      await this.broadcastConversationEvent(conversation.workspaceId, {
        eventType: RealtimeEventType.conversationUpdated,
        data: {
          conversationIds: [conversation.id],
          changes: {
            postponedUntil: conversation.postponedUntil.toISOString(),
          },
        },
      })
    }
    return conversation
  }

  async reactivateForAdvisor(props: {
    workspaceId: string
    conversationId: string
    actorUserId: string
    expectedAssignedUserId: string | null
    expectedAssignedInboxTeamId: string | null
    expectedPostponedUntil: Date
  }) {
    const conversation = await reactivateConversationForAdvisor(props)
    try {
      await this.invalidate({
        workspaceId: conversation.workspaceId,
        ids: [conversation.id],
      })
    } catch (err) {
      logger.warn(
        { err, conversationId: conversation.id },
        "postpone cache invalidation failed",
      )
    }
    await this.broadcastConversationEvent(conversation.workspaceId, {
      eventType: RealtimeEventType.conversationUpdated,
      data: {
        conversationIds: [conversation.id],
        changes: { postponedUntil: null },
      },
    })
    return conversation
  }

  /**
   * Clears due postpones in bounded batches. The conditional update makes
   * overlapping scans safe: only the scan that actually clears a row
   * broadcasts it, and a row that is no longer due is left untouched.
   */
  async endDuePostponements(props?: { now?: Date; limit?: number }) {
    const now = props?.now ?? new Date()
    const limit = props?.limit ?? 500
    const maxBatches = 10
    let processed = 0

    for (let batch = 0; batch < maxBatches; batch++) {
      const due = await db
        .select({
          id: conversationModel.id,
          workspaceId: conversationModel.workspaceId,
        })
        .from(conversationModel)
        .where(
          and(
            isNotNull(conversationModel.postponedUntil),
            lte(conversationModel.postponedUntil, now),
          ),
        )
        .limit(limit)
      if (due.length === 0) {
        break
      }

      const idsByWorkspace = new Map<string, string[]>()
      for (const row of due) {
        const ids = idsByWorkspace.get(row.workspaceId) ?? []
        ids.push(row.id)
        idsByWorkspace.set(row.workspaceId, ids)
      }

      for (const [workspaceId, ids] of idsByWorkspace) {
        const cleared = await db
          .update(conversationModel)
          .set({ postponedUntil: null })
          .where(
            and(
              eq(conversationModel.workspaceId, workspaceId),
              inArray(conversationModel.id, ids),
              isNotNull(conversationModel.postponedUntil),
              lte(conversationModel.postponedUntil, now),
            ),
          )
          .returning({ id: conversationModel.id })
        if (cleared.length === 0) {
          continue
        }
        const clearedIds = cleared.map((row) => row.id)
        processed += clearedIds.length
        try {
          await this.invalidate({ workspaceId, ids: clearedIds })
        } catch (err) {
          logger.warn(
            { err, workspaceId, conversationIds: clearedIds },
            "postpone cache invalidation failed",
          )
        }
        await this.broadcastConversationEvent(workspaceId, {
          eventType: RealtimeEventType.conversationUpdated,
          data: {
            conversationIds: clearedIds,
            changes: { postponedUntil: null },
          },
        })
      }

      if (due.length < limit) {
        break
      }
    }

    return { processed }
  }

  private async publishAdvisorTransition(
    conversation: ConversationModel,
    actorUserId: string,
    assignmentKind: "transfer" | "take" | "release" | "queue",
  ) {
    const triggerHandler = {
      transfer: "transferConversation",
      take: "takeConversation",
      release: "releaseConversation",
      queue: "assignConversationQueue",
    }[assignmentKind]
    try {
      await this.publishAssignment({
        workspaceId: conversation.workspaceId,
        conversations: [conversation],
        assignedUserId: conversation.assignedUserId,
        assignedInboxTeamId: conversation.assignedInboxTeamId,
        assignedBy: actorUserId,
        assignmentKind,
        eventId: createId(),
        triggerContext: {
          triggerSource: "api",
          triggerHandler,
          triggerType: "conversation_assigned",
        },
      })
    } catch (err) {
      logger.warn(
        { err, conversationId: conversation.id },
        "assignment publication failed after commit",
      )
    }
  }

  private async publishAssignment(props: {
    workspaceId: string
    conversations: { id: string; contactId: string }[]
    assignedUserId: string | null
    assignedInboxTeamId: string | null
    assignedBy?: string
    triggerContext: TriggerContext
    assignmentKind?: "transfer" | "take" | "release" | "queue"
    eventId?: string
  }) {
    const {
      workspaceId,
      conversations,
      assignedUserId,
      assignedInboxTeamId,
      triggerContext,
    } = props
    const ids = conversations.map((conversation) => conversation.id)
    const publish = async (operation: () => unknown) => {
      try {
        await operation()
      } catch (err) {
        if (!props.eventId) {
          throw err
        }
        logger.warn(
          { err, workspaceId, conversationIds: ids },
          "post-commit assignment side effect failed",
        )
      }
    }
    await publish(() => this.invalidate({ workspaceId, ids }))

    await this.broadcastConversationEvent(workspaceId, {
      eventType: RealtimeEventType.conversationUpdated,
      data: {
        conversationIds: ids,
        changes: {
          assignedUserId,
          assignedInboxTeamId,
          postponedUntil: null,
        },
      },
    })
    await this.broadcastConversationEvent(workspaceId, {
      eventType: RealtimeEventType.conversationAssigned,
      data: {
        conversationIds: ids,
        assignedUserId,
        assignedInboxTeamId,
        assignedBy: props.assignedBy ?? null,
        ...(props.assignmentKind
          ? { assignmentKind: props.assignmentKind, eventId: props.eventId }
          : {}),
      },
    })

    if (assignedUserId && assignedUserId !== props.assignedBy) {
      try {
        await notificationQueue.addBulk(
          conversations.map((conv) => ({
            name: NotificationJobAction.notifyConversationAssigned,
            data: {
              type: NotificationJobAction.notifyConversationAssigned,
              data: { workspaceId, conversationId: conv.id, assignedUserId },
            },
            opts: {
              jobId: `notify-assigned-${conv.id}-${assignedUserId}${props.eventId ? `-${props.eventId}` : ""}`,
            },
          })),
        )
      } catch (err) {
        logger.warn(
          { err, workspaceId, conversationIds: ids },
          "conversation-assigned notification bulk enqueue failed",
        )
      }
    }

    const assignedTo = assignedUserId || assignedInboxTeamId
    for (const conv of conversations) {
      if (assignedTo) {
        await publish(() =>
          emitConversationAssigned(
            workspaceId,
            conv.contactId,
            conv.id,
            assignedTo,
            props.assignedBy,
          ),
        )
        await publish(() =>
          emit("analytics:dashboard", {
            eventType: "conversation:assigned",
            workspaceId,
            conversationId: conv.id,
            toAssignee: assignedTo,
            occurredAt: new Date(),
            metadata: { triggerContext },
          }),
        )
      } else {
        await publish(() =>
          emitConversationUnassigned(
            workspaceId,
            conv.contactId,
            conv.id,
            props.assignedBy,
          ),
        )
        await publish(() =>
          emit("analytics:dashboard", {
            eventType: "conversation:unassigned",
            workspaceId,
            conversationId: conv.id,
            occurredAt: new Date(),
            metadata: { triggerContext },
          }),
        )
      }
    }
  }

  async updateBotEnabled(props: {
    workspaceId: string
    ids: string[]
    botEnabled: boolean
    botResumeAt?: Date | null
    tx?: DatabaseClient
  }): Promise<void> {
    const { workspaceId, ids, botEnabled, tx = db } = props
    let botResumeAt: Date | null
    if (props.botResumeAt !== undefined) {
      botResumeAt = props.botResumeAt
    } else if (botEnabled) {
      botResumeAt = null
    } else {
      botResumeAt = new Date(Date.now() + BOT_DISABLE_DURATION_MS)
    }
    await tx
      .update(conversationModel)
      .set({ botEnabled, botResumeAt })
      .where(
        and(
          eq(conversationModel.workspaceId, workspaceId),
          inArray(conversationModel.id, ids),
        ),
      )
    await this.invalidate({ workspaceId, ids })

    await this.broadcastConversationEvent(workspaceId, {
      eventType: RealtimeEventType.conversationUpdated,
      data: { conversationIds: ids, changes: { botEnabled } },
    })
  }

  async updateFollowed(props: {
    workspaceId: string
    id: string
    contactId: string
    followed: boolean
    userId?: string
    triggerContext: TriggerContext
    tx?: DatabaseClient
  }): Promise<void> {
    const {
      workspaceId,
      id,
      contactId,
      followed,
      triggerContext,
      tx = db,
    } = props
    await tx
      .update(conversationModel)
      .set({ followed })
      .where(
        and(
          eq(conversationModel.id, id),
          eq(conversationModel.workspaceId, workspaceId),
        ),
      )
    await this.invalidate({ workspaceId, ids: [id] })

    await this.broadcastConversationEvent(workspaceId, {
      eventType: RealtimeEventType.conversationUpdated,
      data: { conversationIds: [id], changes: { followed } },
    })

    if (followed) {
      await emitConversationFollowUp(workspaceId, contactId, id, props.userId)
    }

    emit("analytics:dashboard", {
      eventType: followed ? "conversation:followed" : "conversation:unfollowed",
      workspaceId,
      conversationId: id,
      occurredAt: new Date(),
      metadata: { triggerContext },
    })
  }

  /**
   * Conditional assignment used by the "assign to the replying agent"
   * workspace setting. Only an unassigned conversation (no agent, no team) is
   * claimed, so a concurrent takeover or queue assignment wins and the reply
   * never steals it.
   */
  async claimUnassignedForAgent(props: {
    workspaceId: string
    conversationId: string
    actorUserId: string
  }): Promise<ConversationModel | undefined> {
    const [updated] = await db
      .update(conversationModel)
      .set({ assignedUserId: props.actorUserId, assignedInboxTeamId: null })
      .where(
        and(
          eq(conversationModel.workspaceId, props.workspaceId),
          eq(conversationModel.id, props.conversationId),
          isNull(conversationModel.assignedUserId),
          isNull(conversationModel.assignedInboxTeamId),
        ),
      )
      .returning()
    if (!updated) {
      return
    }
    try {
      await this.invalidate({
        workspaceId: props.workspaceId,
        ids: [props.conversationId],
      })
    } catch (err) {
      logger.warn(
        { err, conversationId: props.conversationId },
        "reply assignment cache invalidation failed",
      )
    }
    await this.publishAdvisorTransition(updated, props.actorUserId, "take")
    return updated
  }

  async updateReadStatus(props: {
    workspaceId: string
    id: string
    agentLastReadAt: Date | null
    tx?: DatabaseClient
  }): Promise<void> {
    const { workspaceId, id, agentLastReadAt, tx = db } = props
    await tx
      .update(conversationModel)
      .set({ agentLastReadAt })
      .where(
        and(
          eq(conversationModel.id, id),
          eq(conversationModel.workspaceId, workspaceId),
        ),
      )
    await this.invalidate({ workspaceId, ids: [id] })

    await this.broadcastConversationEvent(workspaceId, {
      eventType: RealtimeEventType.conversationUpdated,
      data: {
        conversationIds: [id],
        changes: { agentLastReadAt: agentLastReadAt?.toISOString() ?? null },
      },
    })
  }

  /**
   * Contact-side companion to updateReadStatus. Shared by read-receipt worker
   * paths so conversation and contact-inbox tracking stay in sync.
   */
  async markReadByContact(props: {
    workspaceId: string
    conversationId: string
    contactInboxId: string
    contactId: string
    seenAt: Date
  }): Promise<void> {
    const { workspaceId, conversationId, contactInboxId, contactId, seenAt } =
      props

    const trackingInvalidation = await db.transaction(async (tx) => {
      await tx
        .update(conversationModel)
        .set({ contactLastReadAt: seenAt })
        .where(
          and(
            eq(conversationModel.id, conversationId),
            eq(conversationModel.workspaceId, workspaceId),
          ),
        )

      return await contactInboxService.updateTracking({
        tx,
        contactInboxId,
        contactId,
        workspaceId,
        data: { contactLastReadAt: seenAt },
      })
    })

    if (trackingInvalidation) {
      await contactInboxService.invalidateTracking(trackingInvalidation)
    }

    await this.invalidate({ workspaceId, ids: [conversationId] })
  }

  async updateAIContextLastMessageId(props: {
    workspaceId: string
    conversationId: string
    messageId: string | null
    tx?: DatabaseClient
  }): Promise<void> {
    const { workspaceId, conversationId, messageId, tx = db } = props
    await tx
      .update(conversationModel)
      .set({ aiContextLastMessageId: messageId })
      .where(
        and(
          eq(conversationModel.id, conversationId),
          eq(conversationModel.workspaceId, workspaceId),
        ),
      )
    await this.invalidate({ workspaceId, ids: [conversationId] })
  }

  /**
   * Batched activity + AI-context-marker advance for coexist sync writes.
   * ONE VALUES-join UPDATE for the whole bulk (mirrors the pre-existing
   * `lastActivityAt`-only UPDATE in `applyCoexistActivityUpdates`), extended
   * to also advance `aiContextLastMessageId`.
   *
   * Both columns are advance-only and NULL-guarded per row: a null
   * `newestMessageAt` leaves `lastActivityAt` untouched, and a null
   * `aiMarkerMessageId` leaves `aiContextLastMessageId` untouched. The marker
   * only ever moves FORWARD to a message id actually inserted by a coexist
   * sync for that conversation (either direction) — never backwards, and
   * never to an arbitrary id — so a stale/replayed batch can never regress
   * it. Callers dedup rows by `conversationId` before calling this.
   */
  async bulkAdvanceActivityAndAiContextMarker(props: {
    workspaceId: string
    rows: Array<{
      conversationId: string
      newestMessageAt: Date | null
      /** Id of the newest sync-inserted message (either direction); null = leave marker untouched. */
      aiMarkerMessageId: string | null
    }>
    tx?: DatabaseClient
  }): Promise<void> {
    const { workspaceId, rows, tx = db } = props
    if (rows.length === 0) {
      return
    }

    const valueRows = rows.map(
      (row) => sql`(
        ${row.conversationId}::int8,
        ${row.newestMessageAt}::timestamptz,
        ${row.aiMarkerMessageId}::int8
      )`,
    )

    await tx.execute(sql`
      UPDATE "Conversation" AS t
      SET "lastActivityAt" = CASE
            WHEN u.ts IS NOT NULL AND (t."lastActivityAt" IS NULL OR t."lastActivityAt" < u.ts) THEN u.ts
            ELSE t."lastActivityAt" END,
          "aiContextLastMessageId" = CASE
            WHEN u.marker IS NOT NULL AND (t."aiContextLastMessageId" IS NULL OR t."aiContextLastMessageId" < u.marker) THEN u.marker
            ELSE t."aiContextLastMessageId" END
      FROM (VALUES ${sql.join(valueRows, sql`, `)}) AS u(id, ts, marker)
      WHERE t."id" = u.id AND t."workspaceId" = ${workspaceId}::int8
    `)

    await this.invalidate({
      workspaceId,
      ids: rows.map((row) => row.conversationId),
    })
  }

  async updateFlowStepState(props: {
    workspaceId: string
    conversationId: string
    currentStep?: string | null
    lastActivityAt?: Date
    lastStep?: string | null
    tx?: DatabaseClient
  }): Promise<void> {
    const { workspaceId, conversationId, tx = db } = props
    const data: Partial<typeof conversationModel.$inferInsert> = {}
    if ("currentStep" in props) {
      data.currentStep = props.currentStep
    }
    if ("lastActivityAt" in props) {
      data.lastActivityAt = props.lastActivityAt
    }
    if ("lastStep" in props) {
      data.lastStep = props.lastStep
    }

    if (Object.keys(data).length === 0) {
      return
    }

    await tx
      .update(conversationModel)
      .set(data)
      .where(
        and(
          eq(conversationModel.id, conversationId),
          eq(conversationModel.workspaceId, workspaceId),
        ),
      )
    if (!props.tx) {
      await this.invalidate({ workspaceId, ids: [conversationId] })
    }
  }

  // ─── Bot state helpers ───────────────────────────────────────────────────

  async requestHumanHandoff(props: {
    workspaceId: string
    conversationId: string
    contactId: string
  }): Promise<boolean> {
    const [updated] = await db
      .update(conversationModel)
      .set({
        botEnabled: false,
        botResumeAt: sql`case when ${conversationModel.botEnabled} then ${new Date(Date.now() + BOT_DISABLE_DURATION_MS)} else ${conversationModel.botResumeAt} end`,
        humanAttentionWaiting: sql`case when ${conversationModel.assignedUserId} is null then true else ${conversationModel.humanAttentionWaiting} end`,
      })
      .where(
        and(
          eq(conversationModel.workspaceId, props.workspaceId),
          eq(conversationModel.id, props.conversationId),
          eq(conversationModel.contactId, props.contactId),
          or(
            eq(conversationModel.botEnabled, true),
            and(
              isNull(conversationModel.assignedUserId),
              sql`${conversationModel.humanAttentionWaiting} is distinct from true`,
            ),
          ),
        ),
      )
      .returning({ id: conversationModel.id })
    if (!updated) {
      return false
    }
    try {
      await this.invalidate({
        workspaceId: props.workspaceId,
        ids: [props.conversationId],
      })
    } catch (err) {
      logger.warn(
        { err, conversationId: props.conversationId },
        "human handoff cache invalidation failed",
      )
    }
    await this.broadcastConversationEvent(props.workspaceId, {
      eventType: RealtimeEventType.conversationUpdated,
      data: {
        conversationIds: [props.conversationId],
        changes: { botEnabled: false },
      },
    })
    return true
  }

  async transferToHuman(props: {
    workspaceId: string
    conversation: { id: string; contactId: string }
    userId?: string
    triggerContext: TriggerContext
  }): Promise<void> {
    const { workspaceId, conversation } = props
    const updated = await this.requestHumanHandoff({
      workspaceId,
      conversationId: conversation.id,
      contactId: conversation.contactId,
    })
    if (!updated) {
      return
    }
    await emitConversationTransferredToHuman(
      workspaceId,
      conversation.contactId,
      conversation.id,
      props.userId,
    )
    await emit("analytics:dashboard", {
      eventType: "conversation:transferred_to_human",
      workspaceId,
      conversationId: conversation.id,
      occurredAt: new Date(),
      metadata: { triggerContext: props.triggerContext },
    })
  }

  async disableBotState(props: {
    workspaceId: string
    conversations: { id: string; contactId: string }[]
    userId?: string
    triggerContext: TriggerContext
    tx?: DatabaseClient
  }): Promise<void> {
    await this.updateBotEnabled({
      workspaceId: props.workspaceId,
      ids: props.conversations.map((c) => c.id),
      botEnabled: false,
      tx: props.tx,
    })

    for (const conv of props.conversations) {
      await emitConversationTransferredToHuman(
        props.workspaceId,
        conv.contactId,
        conv.id,
        props.userId,
      )

      emit("analytics:dashboard", {
        eventType: "conversation:transferred_to_human",
        workspaceId: props.workspaceId,
        conversationId: conv.id,
        occurredAt: new Date(),
        metadata: { triggerContext: props.triggerContext },
      })
    }
  }

  async enableBotState(props: {
    workspaceId: string
    conversations: { id: string; contactId: string }[]
    userId?: string
    triggerContext: TriggerContext
    tx?: DatabaseClient
  }): Promise<void> {
    await this.updateBotEnabled({
      workspaceId: props.workspaceId,
      ids: props.conversations.map((c) => c.id),
      botEnabled: true,
      botResumeAt: null,
      tx: props.tx,
    })

    for (const conv of props.conversations) {
      await emitConversationTransferredToBot(
        props.workspaceId,
        conv.contactId,
        conv.id,
        props.userId,
      )

      emit("analytics:dashboard", {
        eventType: "conversation:transferred_to_bot",
        workspaceId: props.workspaceId,
        conversationId: conv.id,
        occurredAt: new Date(),
        metadata: { triggerContext: props.triggerContext },
      })
    }
  }

  async ensureActive(
    conversation: Pick<
      ConversationModel,
      "id" | "workspaceId" | "contactId" | "botEnabled" | "botResumeAt"
    >,
    tx?: DatabaseClient,
  ): Promise<boolean> {
    if (conversation.botEnabled) {
      return true
    }

    if (!conversation.botResumeAt || conversation.botResumeAt > new Date()) {
      return false
    }

    await this.enableBotState({
      workspaceId: conversation.workspaceId,
      conversations: [
        { id: conversation.id, contactId: conversation.contactId },
      ],
      triggerContext: {
        triggerSource: "system",
        triggerHandler: "ensureActive",
        triggerType: "bot_auto_resume",
      },
      tx,
    })

    return true
  }

  // ─── Realtime ────────────────────────────────────────────────────────────

  /**
   * Best-effort realtime broadcast via the chat queue (same path used by
   * message create/edit/delete). Never blocks or fails the caller's mutation
   * — errors are logged and swallowed.
   */
  private async broadcastConversationEvent(
    workspaceId: string,
    event:
      | {
          eventType: typeof RealtimeEventType.conversationCreated
          data: unknown
        }
      | {
          eventType: typeof RealtimeEventType.conversationUpdated
          data: {
            conversationIds: string[]
            changes: RealtimeEventConversationUpdatedChanges
          }
        }
      | {
          eventType: typeof RealtimeEventType.conversationAssigned
          data: RealtimeEventConversationAssigned["data"]
        },
  ): Promise<void> {
    try {
      await chatQueue.add(ChatJobAction.broadcastEvent, {
        type: ChatJobAction.broadcastEvent,
        data: { workspaceId, event },
      })
    } catch (err) {
      logger.warn(
        { err, workspaceId, eventType: event.eventType },
        "conversation realtime broadcast enqueue failed",
      )
    }
  }

  // ─── Cache ───────────────────────────────────────────────────────────────

  async invalidate(props: {
    workspaceId: string
    ids?: string[]
  }): Promise<void> {
    const tags = [
      this.cachePrefix,
      `${this.cachePrefix}:${props.workspaceId}`,
      ...(props.ids?.map((id) => `${this.cachePrefix}:${id}`) ?? []),
    ]
    await this.invalidateCacheTags(tags)
  }
}

export const conversationService = new ConversationService()
