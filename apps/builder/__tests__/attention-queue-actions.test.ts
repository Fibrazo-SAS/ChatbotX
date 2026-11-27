// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  createWithNewTeam: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  list: vi.fn(),
  tags: vi.fn(),
  membership: vi.fn(),
  trialExpired: false,
  scheduled: false,
}))

vi.mock("server-only", () => ({}))
vi.mock("@chatbotx.io/business", () => ({
  attentionQueueService: {
    createWithNewTeam: mocks.createWithNewTeam,
    create: mocks.create,
    update: mocks.update,
    delete: mocks.delete,
    list: mocks.list,
  },
  isWorkspaceScheduledForDeletion: () => mocks.scheduled,
  tagService: { listOptions: mocks.tags },
}))
vi.mock("@/lib/auth/utils", () => ({
  getCurrentUserAndTargetWorkspace: mocks.membership,
}))
vi.mock("next-intl/server", () => ({
  getTranslations: async () => () => "Super admin required",
}))
vi.mock("@/lib/safe-action", () => {
  function actionClient(allowExpired: boolean) {
    return {
      bindArgsSchemas(bound: { parse: (value: unknown) => unknown }[]) {
        let schema: { parse: (value: unknown) => unknown }
        const chain = {
          inputSchema(inputSchema: typeof schema) {
            schema = inputSchema
            return chain
          },
          action(handler: (props: unknown) => unknown) {
            return async (workspaceId: unknown, input: unknown) => {
              const parsedWorkspaceId = bound[0].parse(workspaceId)
              const parsedInput = schema.parse(input)
              if (!allowExpired && (mocks.trialExpired || mocks.scheduled)) {
                throw new Error("Workspace is read-only")
              }
              return await handler({
                bindArgsParsedInputs: [parsedWorkspaceId],
                parsedInput,
                ctx: { workspace: { id: parsedWorkspaceId } },
              })
            }
          },
        }
        return chain
      },
    }
  }
  return {
    workspaceActionClient: actionClient(false),
    workspaceActionClientAllowExpired: actionClient(true),
  }
})

import {
  createAttentionQueueAction,
  deleteAttentionQueueAction,
  linkAttentionQueueAction,
  updateAttentionQueueAction,
} from "../src/features/attention-queues/actions"
import {
  listAttentionQueues,
  listAttentionQueueTags,
} from "../src/features/attention-queues/queries"

const settings = {
  name: "Support",
  useDefaults: true,
  slots: null,
  averageSessionMinutes: null,
  sessionTimeoutMinutes: null,
  userTimeoutSeconds: null,
  agentTimeoutSeconds: null,
  skillLevel: null,
  tagId: null,
  transferMode: "specific" as const,
  destinationIds: ["20"],
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.trialExpired = false
  mocks.scheduled = false
  mocks.membership.mockImplementation(async (workspaceId: string) =>
    workspaceId === "1"
      ? { targetWorkspaceMember: { permissions: { superAdmin: true } } }
      : null,
  )
  mocks.createWithNewTeam.mockResolvedValue({ id: "10" })
  mocks.create.mockResolvedValue({ id: "10" })
  mocks.update.mockResolvedValue({ id: "10" })
  mocks.delete.mockResolvedValue(undefined)
  mocks.list.mockResolvedValue([])
  mocks.tags.mockResolvedValue([])
})

describe("attention queue authorization and actions", () => {
  test("requires workspace superAdmin for every mutation and read", async () => {
    mocks.membership.mockResolvedValue({
      targetWorkspaceMember: { permissions: { contacts: true } },
    })
    const operations = [
      () => createAttentionQueueAction("1", { queueId: "support", settings }),
      () =>
        linkAttentionQueueAction("1", {
          queueId: "support",
          inboxTeamId: "5",
          settings,
        }),
      () => updateAttentionQueueAction("1", { id: "10", settings }),
      () => deleteAttentionQueueAction("1", { id: "10" }),
      () => listAttentionQueues({ workspaceId: "1" }),
      () => listAttentionQueueTags({ workspaceId: "1" }),
    ]
    for (const operation of operations) {
      await expect(operation()).rejects.toThrow("Super admin required")
    }
    expect(mocks.createWithNewTeam).not.toHaveBeenCalled()
    expect(mocks.create).not.toHaveBeenCalled()
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.delete).not.toHaveBeenCalled()
    expect(mocks.list).not.toHaveBeenCalled()
    expect(mocks.tags).not.toHaveBeenCalled()
  })

  test("rejects a workspace where the caller is not a member", async () => {
    await expect(listAttentionQueues({ workspaceId: "2" })).rejects.toThrow(
      "Super admin required",
    )
    await expect(deleteAttentionQueueAction("2", { id: "10" })).rejects.toThrow(
      "Super admin required",
    )
    await expect(listAttentionQueueTags({ workspaceId: "2" })).rejects.toThrow(
      "Super admin required",
    )
    expect(mocks.list).not.toHaveBeenCalled()
    expect(mocks.delete).not.toHaveBeenCalled()
    expect(mocks.tags).not.toHaveBeenCalled()
  })

  test("creates a queue with a new team and explicitly supports linking an existing team", async () => {
    await expect(
      createAttentionQueueAction("1", { queueId: "support", settings }),
    ).resolves.toEqual({ id: "10" })
    expect(mocks.createWithNewTeam).toHaveBeenCalledWith({
      workspaceId: "1",
      data: { queueId: "support", settings },
    })
    await linkAttentionQueueAction("1", {
      queueId: "support",
      inboxTeamId: "5",
      settings,
    })
    expect(mocks.create).toHaveBeenCalledWith({
      workspaceId: "1",
      data: { queueId: "support", inboxTeamId: "5", settings },
    })
  })

  test("validates immutable ID, default fields and database identifiers", async () => {
    await expect(
      updateAttentionQueueAction("1", {
        id: "10",
        settings: { ...settings, queueId: "changed" },
      } as never),
    ).rejects.toThrow()
    await expect(
      createAttentionQueueAction("1", {
        queueId: "support",
        settings: { ...settings, slots: 5 },
      }),
    ).rejects.toThrow()
    await expect(
      createAttentionQueueAction("1", {
        queueId: "support",
        settings: { ...settings, sessionTimeoutMinutes: 15 },
      }),
    ).rejects.toThrow()
    await expect(
      updateAttentionQueueAction("1", {
        id: "not-10",
        settings,
      }),
    ).rejects.toThrow()
    await expect(
      listAttentionQueues({ workspaceId: "9223372036854775808" }),
    ).rejects.toThrow()
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.createWithNewTeam).not.toHaveBeenCalled()
  })

  test("validates custom parameters and transfer destinations", async () => {
    await expect(
      createAttentionQueueAction("1", {
        queueId: "support",
        settings: { ...settings, useDefaults: false },
      }),
    ).rejects.toThrow()
    await expect(
      createAttentionQueueAction("1", {
        queueId: "support",
        settings: { ...settings, transferMode: "all" },
      }),
    ).rejects.toThrow()
    await expect(
      createAttentionQueueAction("1", {
        queueId: "support",
        settings: { ...settings, destinationIds: ["20", "20"] },
      }),
    ).rejects.toThrow()
    await expect(
      updateAttentionQueueAction("1", {
        id: "10",
        settings: {
          ...settings,
          useDefaults: false,
          slots: 1,
          averageSessionMinutes: 2,
          sessionTimeoutMinutes: 15,
          userTimeoutSeconds: 3,
          agentTimeoutSeconds: 4,
          skillLevel: 5,
          transferMode: "none",
          destinationIds: [],
        },
      }),
    ).resolves.toEqual({ id: "10" })
    expect(mocks.update).toHaveBeenCalledOnce()
    await expect(
      updateAttentionQueueAction("1", {
        id: "10",
        settings: { ...settings, sessionTimeoutMinutes: -1 },
      }),
    ).rejects.toThrow()
  })

  test("propagates rejected foreign references instead of reporting success", async () => {
    mocks.update.mockRejectedValue(new Error("Destination outside workspace"))
    await expect(
      updateAttentionQueueAction("1", { id: "10", settings }),
    ).rejects.toThrow("Destination outside workspace")
    expect(mocks.update).toHaveBeenCalledWith({
      workspaceId: "1",
      id: "10",
      settings,
    })
  })

  test("allows deletion after trial expiry but blocks edits and scheduled deletion", async () => {
    mocks.trialExpired = true
    await expect(
      createAttentionQueueAction("1", { queueId: "support", settings }),
    ).rejects.toThrow("Workspace is read-only")
    await deleteAttentionQueueAction("1", { id: "10" })
    expect(mocks.delete).toHaveBeenCalledWith({ workspaceId: "1", id: "10" })
    mocks.delete.mockClear()
    mocks.scheduled = true
    await expect(deleteAttentionQueueAction("1", { id: "10" })).rejects.toThrow(
      "Workspace deletion scheduled",
    )
    expect(mocks.delete).not.toHaveBeenCalled()
  })

  test("returns only queue settings and destination identifiers", async () => {
    mocks.list.mockResolvedValue([
      {
        id: "10",
        queueId: "support",
        inboxTeamId: "5",
        ...settings,
        destinations: [{ destinationId: "20", workspaceId: "1" }],
        internal: "private",
      },
    ])
    await expect(listAttentionQueues({ workspaceId: "1" })).resolves.toEqual([
      { id: "10", queueId: "support", inboxTeamId: "5", ...settings },
    ])
    expect(mocks.list).toHaveBeenCalledWith({ workspaceId: "1" })
  })

  test("loads automatic tag options through the workspace-scoped service", async () => {
    const tags = [{ id: "30", name: "Support" }]
    mocks.tags.mockResolvedValue(tags)
    await expect(listAttentionQueueTags({ workspaceId: "1" })).resolves.toEqual(
      tags,
    )
    expect(mocks.tags).toHaveBeenCalledExactlyOnceWith({ workspaceId: "1" })
    await expect(
      listAttentionQueueTags({ workspaceId: "not-a-workspace" }),
    ).rejects.toThrow()
    expect(mocks.tags).toHaveBeenCalledOnce()
  })

  test("acknowledges deletion only after the service succeeds", async () => {
    await expect(
      deleteAttentionQueueAction("1", { id: "10" }),
    ).resolves.toEqual({
      id: "10",
    })
    mocks.delete.mockRejectedValueOnce(new Error("Delete failed"))
    await expect(deleteAttentionQueueAction("1", { id: "10" })).rejects.toThrow(
      "Delete failed",
    )
  })
})
