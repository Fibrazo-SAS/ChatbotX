// @vitest-environment node
import { ChatbotXException } from "@chatbotx.io/business/errors"
import { describe, expect, test, vi } from "vitest"
import { CONVERSATION_ASSIGNED_TO_ANOTHER_AGENT_MESSAGE } from "../assignment-error"
import { assertAdvisorCanSend } from "../assignment-guard"

vi.mock("@chatbotx.io/sdk", () => ({
  SdkException: class SdkException extends Error {},
}))

describe("assertAdvisorCanSend", () => {
  test("rejects another advisor with the stable forbidden error", () => {
    const send = () =>
      assertAdvisorCanSend({
        assignedUserId: "other-user",
        currentUserId: "user-1",
      })

    expect(send).toThrow(ChatbotXException)
    expect(send).toThrow(
      expect.objectContaining({
        message: CONVERSATION_ASSIGNED_TO_ANOTHER_AGENT_MESSAGE,
        code: "conversationAssignedToAnotherAgent",
        httpStatusCode: 403,
      }),
    )
  })

  test.each([
    ["self", "user-1", null],
    ["unassigned", null, null],
    ["team", null, "team-1"],
  ])("allows a %s assignment", (_label, assignedUserId, assignedTeamId) => {
    const conversation = { assignedUserId, assignedTeamId }

    expect(() =>
      assertAdvisorCanSend({
        assignedUserId: conversation.assignedUserId,
        currentUserId: "user-1",
      }),
    ).not.toThrow()
  })
})
