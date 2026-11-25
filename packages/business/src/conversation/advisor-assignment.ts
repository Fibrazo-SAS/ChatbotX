import {
  and,
  type DatabaseClient,
  db,
  eq,
  inArray,
  isNull,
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
type TransitionInput = {
  workspaceId: string
  conversationId: string
  actorUserId: string
} & (
  | { kind: "transfer"; recipientUserId: string }
  | {
      kind: "take"
      expectedAssignedUserId: string | null
      expectedAssignedInboxTeamId: string | null
    }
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
  props: TransitionInput,
  recipientUserId: string,
) {
  const members = await tx.query.workspaceMemberModel.findMany({
    where: {
      workspaceId: props.workspaceId,
      userId: { in: [props.actorUserId, recipientUserId] },
    },
    with: { user: true },
  })
  for (const userId of [props.actorUserId, recipientUserId]) {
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
}

export async function transitionAdvisorAssignment(props: TransitionInput) {
  const recipientUserId =
    props.kind === "transfer" ? props.recipientUserId : props.actorUserId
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
    if (props.kind === "transfer") {
      if (conversation.assignedUserId !== props.actorUserId) {
        conflict()
      }
      expected = {
        assignedUserId: props.actorUserId,
        assignedInboxTeamId: conversation.assignedInboxTeamId,
      }
    } else {
      expected = {
        assignedUserId: props.expectedAssignedUserId,
        assignedInboxTeamId: props.expectedAssignedInboxTeamId,
      }
      if (
        conversation.assignedUserId === props.actorUserId ||
        conversation.assignedUserId !== expected.assignedUserId ||
        conversation.assignedInboxTeamId !== expected.assignedInboxTeamId
      ) {
        conflict()
      }
    }
    const [updated] = await tx
      .update(conversationModel)
      .set({ assignedUserId: recipientUserId, assignedInboxTeamId: null })
      .where(
        and(
          eq(conversationModel.workspaceId, props.workspaceId),
          eq(conversationModel.id, props.conversationId),
          expected.assignedUserId === null
            ? isNull(conversationModel.assignedUserId)
            : eq(conversationModel.assignedUserId, expected.assignedUserId),
          expected.assignedInboxTeamId === null
            ? isNull(conversationModel.assignedInboxTeamId)
            : eq(
                conversationModel.assignedInboxTeamId,
                expected.assignedInboxTeamId,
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
