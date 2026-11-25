import { describe, expect, test } from "vitest"
import {
  type ConversationAssignment,
  resolveConversationAssignment,
  resolveTakeChatIntent,
  shouldRecordTakeoverNotice,
} from "../assignment"

describe("resolveConversationAssignment", () => {
  test.each([
    {
      assignedUserId: "me",
      assignedInboxTeamId: null,
      expected: { kind: "mine" },
    },
    {
      assignedUserId: "other",
      assignedInboxTeamId: null,
      expected: { kind: "another-user", userId: "other" },
    },
    {
      assignedUserId: null,
      assignedInboxTeamId: "team",
      expected: { kind: "team", teamId: "team" },
    },
    {
      assignedUserId: null,
      assignedInboxTeamId: null,
      expected: { kind: "unassigned" },
    },
  ])("resolves $expected.kind ownership", ({ expected, ...conversation }) => {
    expect(resolveConversationAssignment(conversation, "me")).toEqual(expected)
  })

  test.each([
    null,
    undefined,
  ])("does not infer current ownership without a session id (%s)", (currentUserId) => {
    expect(
      resolveConversationAssignment(
        { assignedUserId: "other", assignedInboxTeamId: null },
        currentUserId,
      ),
    ).toEqual({ kind: "another-user", userId: "other" })
    expect(
      resolveConversationAssignment(
        { assignedUserId: null, assignedInboxTeamId: null },
        currentUserId,
      ),
    ).toEqual({ kind: "unassigned" })
  })

  test("prioritizes a user assignment over a team id", () => {
    expect(
      resolveConversationAssignment(
        { assignedUserId: "other", assignedInboxTeamId: "team" },
        "me",
      ),
    ).toEqual({ kind: "another-user", userId: "other" })
  })
})

describe("resolveTakeChatIntent", () => {
  test.each<{ assignment: ConversationAssignment; expected: string }>([
    { assignment: { kind: "mine" }, expected: "disabled" },
    {
      assignment: { kind: "another-user", userId: "other" },
      expected: "confirm",
    },
    { assignment: { kind: "team", teamId: "team" }, expected: "take" },
    { assignment: { kind: "unassigned" }, expected: "take" },
  ])("returns $expected for $assignment.kind", ({ assignment, expected }) => {
    expect(resolveTakeChatIntent(assignment)).toBe(expected)
  })
})

describe("shouldRecordTakeoverNotice", () => {
  const takeover = {
    previousAssignedUserId: "me",
    assignedUserId: "other",
    assignedBy: "other",
    currentUserId: "me",
  }

  test("records when another advisor takes the current advisor's chat", () => {
    expect(shouldRecordTakeoverNotice(takeover)).toBe(true)
  })

  test.each([
    { name: "self-initiated reassignment", changes: { assignedBy: "me" } },
    { name: "third-party reassignment", changes: { assignedBy: "manager" } },
    { name: "legacy event", changes: { assignedBy: undefined } },
    { name: "actorless event", changes: { assignedBy: null } },
    {
      name: "previously owned by someone else",
      changes: { previousAssignedUserId: "someone-else" },
    },
    {
      name: "previously unassigned",
      changes: { previousAssignedUserId: null },
    },
    {
      name: "assigned to the current advisor",
      changes: { assignedUserId: "me", assignedBy: "me" },
    },
    {
      name: "unassigned or assigned to a team",
      changes: { assignedUserId: null },
    },
    { name: "missing session", changes: { currentUserId: undefined } },
    { name: "null session", changes: { currentUserId: null } },
  ])("ignores $name", ({ changes }) => {
    expect(shouldRecordTakeoverNotice({ ...takeover, ...changes })).toBe(false)
  })
})
