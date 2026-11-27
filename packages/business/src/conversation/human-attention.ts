export type HumanAttentionWaitingQuery = {
  workspaceId: string
  /** null selects General; omitted selects General and all teams. */
  assignedInboxTeamId?: string | null
  where?: Record<string, unknown>
  now?: Date
}

export function buildHumanAttentionWaitingWhere(
  props: HumanAttentionWaitingQuery,
): Record<string, unknown> {
  return {
    AND: [
      {
        workspaceId: props.workspaceId,
        humanAttentionWaiting: true,
        assignedUserId: { isNull: true },
        archivedAt: { isNull: true },
        OR: [
          { postponedUntil: { isNull: true } },
          { postponedUntil: { lte: props.now ?? new Date() } },
        ],
        ...(props.assignedInboxTeamId === undefined
          ? {}
          : {
              assignedInboxTeamId:
                props.assignedInboxTeamId === null
                  ? { isNull: true }
                  : props.assignedInboxTeamId,
            }),
      },
      props.where ?? {},
    ],
  }
}
