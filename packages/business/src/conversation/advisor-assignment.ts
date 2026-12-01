import {
  and,
  type DatabaseClient,
  db,
  eq,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from "@chatbotx.io/database/client"
import { conversationModel } from "@chatbotx.io/database/schema"
import type {
  UserModel,
  WorkspaceMemberModel,
} from "@chatbotx.io/database/types"
import { ChatbotXException } from "../errors"
import { isCommunity } from "../keys"

type AdvisorMember = WorkspaceMemberModel & { user: UserModel }
type Assignment = {
  assignedUserId: string | null
  assignedInboxTeamId: string | null
}
type AssignmentExpectation = {
  expectedAssignedUserId: string | null
  expectedAssignedInboxTeamId: string | null
}
type TransitionInput = {
  workspaceId: string
  conversationId: string
  actorUserId: string
} & (
  | { kind: "transfer"; recipientUserId: string }
  | ({ kind: "take" } & AssignmentExpectation)
  | ({ kind: "release" } & AssignmentExpectation)
  | ({ kind: "queue"; inboxTeamId: string } & AssignmentExpectation)
)

function isEligibleAdvisor(member: AdvisorMember) {
  const permissions = member.permissions
  return (
    !(member.user.deactivatedAt || member.user.isAnonymous) &&
    (isCommunity() ||
      permissions.superAdmin === true ||
      permissions.contacts === true ||
      permissions.onlyAssignedContacts === true)
  )
}

function conflict(): never {
  throw new ChatbotXException(
    "Conversation assignment changed",
    "assignmentChanged",
    409,
  )
}

export async function listTransferAdvisors(props: {
  workspaceId: string
  excludeUserId: string
}) {
  const members = await db.query.workspaceMemberModel.findMany({
    where: { workspaceId: props.workspaceId },
    with: { user: true },
  })
  if (
    !members.some(
      (member) =>
        member.userId === props.excludeUserId && isEligibleAdvisor(member),
    )
  ) {
    throw new ChatbotXException("Advisor access required", "forbidden", 403)
  }
  const advisors = members.filter(
    (member) =>
      member.userId !== props.excludeUserId && isEligibleAdvisor(member),
  )
  if (advisors.length === 0) {
    return []
  }
  const counts = await db
    .select({
      userId: conversationModel.assignedUserId,
      count: sql<number>`count(*)::int`,
    })
    .from(conversationModel)
    .where(
      and(
        eq(conversationModel.workspaceId, props.workspaceId),
        isNull(conversationModel.archivedAt),
        inArray(
          conversationModel.assignedUserId,
          advisors.map((member) => member.userId),
        ),
      ),
    )
    .groupBy(conversationModel.assignedUserId)
  const byUser = new Map(counts.map((row) => [row.userId, row.count]))
  return advisors.map((member) => ({
    userId: member.userId,
    name: member.user.name?.trim() || member.userId,
    assignedChatCount: byUser.get(member.userId) ?? 0,
  }))
}

async function requireAdvisors(
  tx: DatabaseClient,
  props: { workspaceId: string; actorUserId: string },
  recipientUserId: string | null,
) {
  const userIds = recipientUserId
    ? [props.actorUserId, recipientUserId]
    : [props.actorUserId]
  const members = await tx.query.workspaceMemberModel.findMany({
    where: {
      workspaceId: props.workspaceId,
      userId: { in: userIds },
    },
    with: { user: true },
  })
  for (const userId of userIds) {
    if (
      !members.some(
        (member) => member.userId === userId && isEligibleAdvisor(member),
      )
    ) {
      throw new ChatbotXException(
        "Advisor is not valid",
        "invalidAssignee",
        403,
      )
    }
  }
  const actor = members.find((member) => member.userId === props.actorUserId)
  if (!actor) {
    throw new ChatbotXException("Advisor is not valid", "invalidAssignee", 403)
  }
  return actor
}

function canManagePostponement(
  assignment: Assignment,
  actor: AdvisorMember,
): boolean {
  if (assignment.assignedUserId === actor.userId) {
    return true
  }
  const permissions = actor.permissions
  return (
    assignment.assignedUserId === null &&
    assignment.assignedInboxTeamId === null &&
    (isCommunity() ||
      permissions.superAdmin === true ||
      (permissions.contacts === true &&
        permissions.onlyAssignedContacts !== true))
  )
}

const expectedAssignmentWhere = (expected: Assignment) => [
  expected.assignedUserId === null
    ? isNull(conversationModel.assignedUserId)
    : eq(conversationModel.assignedUserId, expected.assignedUserId),
  expected.assignedInboxTeamId === null
    ? isNull(conversationModel.assignedInboxTeamId)
    : eq(conversationModel.assignedInboxTeamId, expected.assignedInboxTeamId),
]

export async function transitionAdvisorAssignment(props: TransitionInput) {
  let recipientUserId: string | null = null
  if (props.kind === "transfer") {
    recipientUserId = props.recipientUserId
  } else if (props.kind === "take") {
    recipientUserId = props.actorUserId
  }
  if (props.kind === "transfer" && recipientUserId === props.actorUserId) {
    throw new ChatbotXException(
      "Cannot transfer to yourself",
      "invalidAssignee",
      400,
    )
  }
  return await db.transaction(async (tx) => {
    await requireAdvisors(tx, props, recipientUserId)
    const conversation = await tx.query.conversationModel.findFirst({
      where: { workspaceId: props.workspaceId, id: props.conversationId },
    })
    if (!conversation) {
      throw new ChatbotXException("Conversation not found", "notFound", 404)
    }

    let expected: Assignment
    let assignment: Assignment
    if (props.kind === "transfer") {
      if (conversation.assignedUserId !== props.actorUserId) {
        conflict()
      }
      expected = {
        assignedUserId: props.actorUserId,
        assignedInboxTeamId: conversation.assignedInboxTeamId,
      }
      assignment = {
        assignedUserId: props.recipientUserId,
        assignedInboxTeamId: null,
      }
    } else {
      expected = {
        assignedUserId: props.expectedAssignedUserId,
        assignedInboxTeamId: props.expectedAssignedInboxTeamId,
      }
      const assignmentMatches =
        conversation.assignedUserId === expected.assignedUserId &&
        conversation.assignedInboxTeamId === expected.assignedInboxTeamId

      if (props.kind === "take") {
        if (
          conversation.assignedUserId === props.actorUserId ||
          !assignmentMatches
        ) {
          conflict()
        }
        assignment = {
          assignedUserId: props.actorUserId,
          assignedInboxTeamId: null,
        }
      } else {
        if (
          conversation.assignedUserId !== props.actorUserId ||
          !assignmentMatches
        ) {
          conflict()
        }
        if (props.kind === "queue") {
          const team = await tx.query.inboxTeamModel.findFirst({
            where: {
              id: props.inboxTeamId,
              workspaceId: props.workspaceId,
            },
          })
          if (!team) {
            throw new ChatbotXException("Inbox team not found", "notFound", 404)
          }
          assignment = {
            assignedUserId: null,
            assignedInboxTeamId: props.inboxTeamId,
          }
        } else {
          assignment = { assignedUserId: null, assignedInboxTeamId: null }
        }
      }
    }

    let waitingUpdate: { humanAttentionWaiting?: boolean } = {}
    if (assignment.assignedUserId) {
      waitingUpdate = { humanAttentionWaiting: false }
    } else if (props.kind === "release" || props.kind === "queue") {
      // Releasing or queuing an unassigned conversation puts it back in the
      // human-attention queue (General when no team is assigned).
      waitingUpdate = { humanAttentionWaiting: true }
    }

    const [updated] = await tx
      .update(conversationModel)
      .set({
        ...assignment,
        postponedUntil: null,
        ...(props.kind === "take" &&
        conversation.humanAttentionWaiting === true &&
        conversation.assignedInboxTeamId
          ? { humanAttentionQueueTeamId: conversation.assignedInboxTeamId }
          : {}),
        ...waitingUpdate,
      })
      .where(
        and(
          eq(conversationModel.workspaceId, props.workspaceId),
          eq(conversationModel.id, props.conversationId),
          ...expectedAssignmentWhere(expected),
        ),
      )
      .returning()
    if (!updated) {
      conflict()
    }
    return updated
  })
}

export async function reactivateConversationForAdvisor(props: {
  workspaceId: string
  conversationId: string
  actorUserId: string
  expectedAssignedUserId: string | null
  expectedAssignedInboxTeamId: string | null
  expectedPostponedUntil: Date
}) {
  return await db.transaction(async (tx) => {
    const actor = await requireAdvisors(tx, props, null)
    const conversation = await tx.query.conversationModel.findFirst({
      where: { workspaceId: props.workspaceId, id: props.conversationId },
    })
    if (!conversation) {
      throw new ChatbotXException("Conversation not found", "notFound", 404)
    }

    const expected: Assignment = {
      assignedUserId: props.expectedAssignedUserId,
      assignedInboxTeamId: props.expectedAssignedInboxTeamId,
    }
    if (
      !canManagePostponement(conversation, actor) ||
      conversation.assignedUserId !== expected.assignedUserId ||
      conversation.assignedInboxTeamId !== expected.assignedInboxTeamId ||
      !conversation.postponedUntil ||
      conversation.postponedUntil.getTime() !==
        props.expectedPostponedUntil.getTime()
    ) {
      conflict()
    }

    const [updated] = await tx
      .update(conversationModel)
      .set({ postponedUntil: null })
      .where(
        and(
          eq(conversationModel.workspaceId, props.workspaceId),
          eq(conversationModel.id, props.conversationId),
          ...expectedAssignmentWhere(expected),
          eq(conversationModel.postponedUntil, props.expectedPostponedUntil),
        ),
      )
      .returning()
    if (!updated) {
      conflict()
    }
    return updated
  })
}

export async function postponeConversationForAdvisor(props: {
  workspaceId: string
  conversationId: string
  actorUserId: string
  hours: 1 | 4 | 8 | 12
  expectedAssignedUserId: string | null
  expectedAssignedInboxTeamId: string | null
  now?: Date
}) {
  const now = props.now ?? new Date()
  const postponedUntil = new Date(now.getTime() + props.hours * 60 * 60 * 1000)
  return await db.transaction(async (tx) => {
    const actor = await requireAdvisors(tx, props, null)
    const conversation = await tx.query.conversationModel.findFirst({
      where: { workspaceId: props.workspaceId, id: props.conversationId },
    })
    if (!conversation) {
      throw new ChatbotXException("Conversation not found", "notFound", 404)
    }

    const expected: Assignment = {
      assignedUserId: props.expectedAssignedUserId,
      assignedInboxTeamId: props.expectedAssignedInboxTeamId,
    }
    if (
      !canManagePostponement(conversation, actor) ||
      conversation.assignedUserId !== expected.assignedUserId ||
      conversation.assignedInboxTeamId !== expected.assignedInboxTeamId ||
      (conversation.postponedUntil !== null &&
        conversation.postponedUntil > now)
    ) {
      conflict()
    }

    const [updated] = await tx
      .update(conversationModel)
      .set({ postponedUntil })
      .where(
        and(
          eq(conversationModel.workspaceId, props.workspaceId),
          eq(conversationModel.id, props.conversationId),
          ...expectedAssignmentWhere(expected),
          or(
            isNull(conversationModel.postponedUntil),
            lte(conversationModel.postponedUntil, now),
          ),
        ),
      )
      .returning()
    if (!updated) {
      conflict()
    }
    return updated
  })
}
