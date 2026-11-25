// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest"
import { listTransferAdvisorsAction } from "../src/features/conversations/actions/list-transfer-advisors.action"
import { takeConversationAction } from "../src/features/conversations/actions/take-conversation.action"
import { transferConversationAction } from "../src/features/conversations/actions/transfer-conversation.action"

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  transfer: vi.fn(),
  take: vi.fn(),
}))
vi.mock("@chatbotx.io/business", () => ({
  conversationService: {
    listTransferAdvisors: mocks.list,
    transferToAdvisor: mocks.transfer,
    takeForAdvisor: mocks.take,
  },
}))
vi.mock("@/lib/safe-action", () => ({
  workspaceActionClient: {
    bindArgsSchemas: (bound: { parse: (value: unknown) => unknown }[]) => {
      let schema: { parse: (value: unknown) => unknown } | undefined
      const chain = {
        inputSchema: (inputSchema: typeof schema) => {
          schema = inputSchema
          return chain
        },
        action:
          (handler: (props: unknown) => unknown) =>
          (workspaceId: string, input: unknown) =>
            handler({
              bindArgsParsedInputs: [bound[0].parse(workspaceId)],
              parsedInput: schema?.parse(input),
              ctx: { user: { id: "3" } },
            }),
      }
      return chain
    },
  },
}))
const assignment = {
  id: "10",
  assignedUserId: "4",
  assignedInboxTeamId: null,
  workspaceId: "1",
  contactId: "20",
  additionalAttributes: { internal: "private" },
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.list.mockResolvedValue([
    { userId: "4", name: "Advisor", assignedChatCount: 2 },
  ])
  mocks.transfer.mockResolvedValue(assignment)
  mocks.take.mockResolvedValue({ ...assignment, assignedUserId: "3" })
})

describe("conversation-scoped actions", () => {
  test("derives transfer actor from authentication and returns a minimal assignment", async () => {
    const result = await transferConversationAction("1", {
      conversationId: "10",
      recipientUserId: "4",
    })
    expect(mocks.transfer).toHaveBeenCalledWith({
      workspaceId: "1",
      conversationId: "10",
      recipientUserId: "4",
      actorUserId: "3",
    })
    expect(result).toEqual({
      id: "10",
      assignedUserId: "4",
      assignedInboxTeamId: null,
    })
  })

  test("passes both reviewed assignment fields when taking a single chat", async () => {
    await takeConversationAction("1", {
      conversationId: "10",
      expectedAssignedUserId: "4",
      expectedAssignedInboxTeamId: null,
    })
    expect(mocks.take).toHaveBeenCalledWith({
      workspaceId: "1",
      conversationId: "10",
      actorUserId: "3",
      expectedAssignedUserId: "4",
      expectedAssignedInboxTeamId: null,
    })
  })

  test("lists only other advisors for the authenticated member", async () => {
    await listTransferAdvisorsAction("1")
    expect(mocks.list).toHaveBeenCalledWith({
      workspaceId: "1",
      excludeUserId: "3",
    })
  })

  test("rejects invalid identifiers before calling the business mutation", () => {
    expect(() =>
      transferConversationAction("1", {
        conversationId: "",
        recipientUserId: "4",
      }),
    ).toThrow()
    expect(mocks.transfer).not.toHaveBeenCalled()
  })

  test("does not convert a service rejection into success", async () => {
    mocks.transfer.mockRejectedValue(new Error("assignment changed"))
    await expect(
      transferConversationAction("1", {
        conversationId: "10",
        recipientUserId: "4",
      }),
    ).rejects.toThrow("assignment changed")
  })
})
