// @vitest-environment node
import { describe, expect, test } from "vitest"
import {
  isAttentionTimeoutReached,
  resolveAttentionTimeoutSeconds,
} from "../src/features/conversations/queries/attention-timeout"

const queue = {
  inboxTeamId: "team-1",
  userTimeoutSeconds: 120,
  agentTimeoutSeconds: 300,
}

describe("attention timeout", () => {
  test("uses the specific queue's user or agent timeout for the last sender", () => {
    expect(
      resolveAttentionTimeoutSeconds({
        queues: [queue],
        assignedUserId: null,
        assignedInboxTeamId: "team-1",
        humanAttentionQueueTeamId: null,
        lastMessageSenderType: "contact",
      }),
    ).toBe(120)

    expect(
      resolveAttentionTimeoutSeconds({
        queues: [queue],
        assignedUserId: "advisor-1",
        assignedInboxTeamId: null,
        humanAttentionQueueTeamId: "team-1",
        lastMessageSenderType: "user",
      }),
    ).toBe(300)
  })

  test.each([
    "bot",
    "system",
    "api",
  ] as const)("does not start an advisor timeout cycle for %s messages", (senderType) => {
    expect(
      resolveAttentionTimeoutSeconds({
        queues: [queue],
        assignedUserId: "advisor-1",
        assignedInboxTeamId: null,
        humanAttentionQueueTeamId: "team-1",
        lastMessageSenderType: senderType,
      }),
    ).toBeNull()
  })

  test("uses the reference timeout values when a queue is set to defaults", () => {
    expect(
      resolveAttentionTimeoutSeconds({
        queues: [
          {
            inboxTeamId: "team-1",
            userTimeoutSeconds: null,
            agentTimeoutSeconds: null,
          },
        ],
        assignedUserId: null,
        assignedInboxTeamId: "team-1",
        humanAttentionQueueTeamId: null,
        lastMessageSenderType: "contact",
      }),
    ).toBe(120)
    expect(
      resolveAttentionTimeoutSeconds({
        queues: [
          {
            inboxTeamId: "team-1",
            userTimeoutSeconds: null,
            agentTimeoutSeconds: null,
          },
        ],
        assignedUserId: "advisor-1",
        assignedInboxTeamId: null,
        humanAttentionQueueTeamId: "team-1",
        lastMessageSenderType: "user",
      }),
    ).toBe(300)
  })

  test("does not apply a timeout without a queue, message, or positive threshold", () => {
    expect(
      resolveAttentionTimeoutSeconds({
        queues: [queue],
        assignedUserId: "advisor-1",
        assignedInboxTeamId: null,
        humanAttentionQueueTeamId: null,
        lastMessageSenderType: "contact",
      }),
    ).toBeNull()
    expect(
      isAttentionTimeoutReached({
        timeoutSeconds: 0,
        lastMessageAt: new Date(0),
        nowMs: 120_000,
      }),
    ).toBe(false)
  })

  test("reaches the configured threshold inclusively and restarts from a new message", () => {
    const firstMessageAt = new Date(1000)
    expect(
      isAttentionTimeoutReached({
        timeoutSeconds: 120,
        lastMessageAt: firstMessageAt,
        nowMs: 120_999,
      }),
    ).toBe(false)
    expect(
      isAttentionTimeoutReached({
        timeoutSeconds: 120,
        lastMessageAt: firstMessageAt,
        nowMs: 121_000,
      }),
    ).toBe(true)
    expect(
      isAttentionTimeoutReached({
        timeoutSeconds: 120,
        lastMessageAt: new Date(121_000),
        nowMs: 121_000,
      }),
    ).toBe(false)
  })
})
