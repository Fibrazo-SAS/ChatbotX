type Candidate = { count: number }

/**
 * Pick the auto-assign destination. Legacy behavior chooses the candidate with
 * the fewest conversations. With `prioritizeFewerQueues`, user candidates are
 * ordered by inbox-team membership count first, then conversation count.
 * Mixed user/team sets keep legacy ordering because queue counts are not
 * comparable between a user and a team.
 *
 * Ties keep the first candidate in insertion order.
 */
export function pickAutoAssignKey(
  allocation: Record<string, Candidate>,
  queuesByUser: Map<string, number>,
  prioritizeFewerQueues: boolean,
): string {
  const keys = Object.keys(allocation)
  const compareQueues =
    prioritizeFewerQueues && keys.every((key) => key.startsWith("u_"))

  let selected = ""
  let bestQueues = Number.POSITIVE_INFINITY
  let bestCount = Number.POSITIVE_INFINITY

  for (const key of keys) {
    const count = allocation[key]?.count ?? Number.POSITIVE_INFINITY
    const queues = compareQueues ? (queuesByUser.get(key.slice(2)) ?? 0) : 0
    const better = compareQueues
      ? queues < bestQueues || (queues === bestQueues && count < bestCount)
      : count < bestCount
    if (better) {
      selected = key
      bestQueues = queues
      bestCount = count
    }
  }

  return selected
}
