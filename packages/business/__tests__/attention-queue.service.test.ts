import {
  attentionQueueDestinationModel,
  attentionQueueModel,
  inboxTeamMemberModel,
  inboxTeamModel,
} from "@chatbotx.io/database/schema"
import { beforeEach, describe, expect, test, vi } from "vitest"
import type { AttentionQueueSettings } from "../src/attention-queue/service"

const mocks = vi.hoisted(() => {
  const teamFind = vi.fn()
  const tagFind = vi.fn()
  const queueFind = vi.fn()
  const queueList = vi.fn()
  const linkedQueueFind = vi.fn()
  const returning = vi.fn()
  const values = vi.fn(() => ({ returning }))
  const where = vi.fn(() => ({ returning }))
  const set = vi.fn(() => ({ where }))
  const deleteWhere = vi.fn()
  const tx = {
    query: {
      inboxTeamModel: { findFirst: teamFind, findMany: vi.fn() },
      tagModel: { findFirst: tagFind },
      attentionQueueModel: { findFirst: queueFind, findMany: queueList },
      conversationTypeQueueModel: { findFirst: linkedQueueFind },
    },
    insert: vi.fn(() => ({ values })),
    update: vi.fn(() => ({ set })),
    delete: vi.fn(() => ({ where: deleteWhere })),
  }
  return {
    teamFind,
    tagFind,
    queueFind,
    queueList,
    linkedQueueFind,
    returning,
    values,
    where,
    set,
    deleteWhere,
    tx,
    transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
  }
})

vi.mock("@chatbotx.io/database/client", () => ({
  db: { ...mocks.tx, transaction: mocks.transaction },
  and: (...values: unknown[]) => ({ and: values }),
  eq: (column: unknown, value: unknown) => ({ column, value }),
  inArray: (column: unknown, value: unknown) => ({ column, value }),
  isForeignKeyViolationError: () => false,
}))

vi.mock("@chatbotx.io/redis", () => ({
  withCache: vi.fn(),
  invalidateCacheByTags: vi.fn(),
}))

vi.mock("../src/audit/dispatcher", () => ({
  dispatchAuditRecord: vi.fn(),
}))

vi.mock("../src/logger", () => ({
  logger: { warn: vi.fn() },
}))

import { invalidateCacheByTags } from "@chatbotx.io/redis"
import { attentionQueueService } from "../src/attention-queue/service"
import { dispatchAuditRecord } from "../src/audit/dispatcher"
import { inboxTeamService } from "../src/enterprise/inbox-team/service"
import { logger } from "../src/logger"

const defaults: AttentionQueueSettings = {
  name: "Support",
  useDefaults: true,
  slots: null,
  averageSessionMinutes: null,
  sessionTimeoutMinutes: null,
  userTimeoutSeconds: null,
  agentTimeoutSeconds: null,
  skillLevel: null,
  tagId: null,
  transferMode: "specific",
  destinationIds: ["20"],
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.teamFind.mockResolvedValue({ id: "5" })
  mocks.tagFind.mockResolvedValue({ id: "30" })
  mocks.queueList.mockResolvedValue([{ id: "20" }])
  mocks.returning.mockResolvedValue([{ id: "10", queueId: "support" }])
  mocks.deleteWhere.mockResolvedValue(undefined)
  mocks.linkedQueueFind.mockResolvedValue(undefined)
  mocks.tx.query.inboxTeamModel.findMany.mockResolvedValue([{ id: "5" }])
  mocks.queueFind.mockResolvedValue(undefined)
})

describe("attentionQueueService", () => {
  test("creates a workspace-scoped configuration with unset default values", async () => {
    await attentionQueueService.create({
      workspaceId: "1",
      data: { queueId: "support", inboxTeamId: "5", settings: defaults },
    })

    expect(mocks.teamFind).toHaveBeenCalledWith({
      where: { workspaceId: "1", id: "5" },
      columns: { id: true },
    })
    expect(mocks.queueList).toHaveBeenCalledWith({
      where: { workspaceId: "1", id: { in: ["20"] } },
      columns: { id: true },
    })
    expect(mocks.values).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "1",
        inboxTeamId: "5",
        queueId: "support",
        slots: null,
      }),
    )
    expect(mocks.values).toHaveBeenCalledWith([
      { workspaceId: "1", sourceId: "10", destinationId: "20" },
    ])
  })

  test("rejects a team outside the workspace before insertion", async () => {
    mocks.teamFind.mockResolvedValue(undefined)
    await expect(
      attentionQueueService.create({
        workspaceId: "1",
        data: { queueId: "support", inboxTeamId: "5", settings: defaults },
      }),
    ).rejects.toThrow("Inbox team not found")
    expect(mocks.tx.insert).not.toHaveBeenCalled()
  })

  test("rejects foreign or deleted tags and destinations", async () => {
    mocks.tagFind.mockResolvedValue(undefined)
    await expect(
      attentionQueueService.update({
        workspaceId: "1",
        id: "10",
        settings: { ...defaults, tagId: "30" },
      }),
    ).rejects.toThrow("Tag not found in workspace")
    expect(mocks.tagFind).toHaveBeenCalledWith({
      where: { id: "30", workspaceId: "1", deletedAt: { isNull: true } },
      columns: { id: true },
    })
    mocks.queueList.mockResolvedValue([])
    await expect(
      attentionQueueService.update({
        workspaceId: "1",
        id: "10",
        settings: defaults,
      }),
    ).rejects.toThrow("Destination queue not found in workspace")
  })

  test("rejects invented defaults, duplicate destinations and edits to queue ID", async () => {
    const input = { workspaceId: "1", id: "10", settings: defaults }
    await expect(
      attentionQueueService.update({
        ...input,
        settings: { ...defaults, slots: 5 },
      }),
    ).rejects.toThrow("Invalid queue configuration")
    await expect(
      attentionQueueService.update({
        ...input,
        settings: { ...defaults, destinationIds: ["20", "20"] },
      }),
    ).rejects.toThrow("Invalid queue configuration")
    await expect(
      attentionQueueService.update({
        ...input,
        settings: { ...defaults, queueId: "new" } as AttentionQueueSettings,
      }),
    ).rejects.toThrow("Invalid queue configuration")
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  test("persists a non-negative session limit as a separate optional setting", async () => {
    await attentionQueueService.update({
      workspaceId: "1",
      id: "10",
      settings: {
        ...defaults,
        useDefaults: false,
        sessionTimeoutMinutes: 15,
        slots: 1,
        averageSessionMinutes: 2,
        userTimeoutSeconds: 3,
        agentTimeoutSeconds: 4,
        skillLevel: 5,
      },
    })
    expect(mocks.set).toHaveBeenCalledWith(
      expect.objectContaining({ sessionTimeoutMinutes: 15 }),
    )
    await expect(
      attentionQueueService.update({
        workspaceId: "1",
        id: "10",
        settings: { ...defaults, sessionTimeoutMinutes: -1 },
      }),
    ).rejects.toThrow("Invalid queue configuration")
  })

  test("keeps specific mode with an empty destination list and never updates the readable ID", async () => {
    await attentionQueueService.update({
      workspaceId: "1",
      id: "10",
      settings: { ...defaults, destinationIds: [] },
    })
    expect(mocks.set).toHaveBeenCalledWith(
      expect.objectContaining({ transferMode: "specific" }),
    )
    expect(mocks.set.mock.calls[0]?.[0]).not.toHaveProperty("queueId")
    expect(mocks.where).toHaveBeenCalledWith({
      and: [
        { column: attentionQueueModel.workspaceId, value: "1" },
        { column: attentionQueueModel.id, value: "10" },
      ],
    })
    expect(mocks.deleteWhere).toHaveBeenCalledWith({
      and: [
        { column: attentionQueueDestinationModel.workspaceId, value: "1" },
        { column: attentionQueueDestinationModel.sourceId, value: "10" },
      ],
    })
    expect(mocks.deleteWhere).toHaveBeenCalledOnce()
    expect(mocks.values).not.toHaveBeenCalled()
  })

  test("rejects self transfers and destination lists for all or none", async () => {
    await expect(
      attentionQueueService.update({
        workspaceId: "1",
        id: "10",
        settings: { ...defaults, destinationIds: ["10"] },
      }),
    ).rejects.toThrow("A queue cannot transfer to itself")
    await expect(
      attentionQueueService.update({
        workspaceId: "1",
        id: "10",
        settings: { ...defaults, transferMode: "all" },
      }),
    ).rejects.toThrow("Invalid queue configuration")
  })

  test("lists queues only for the requested workspace", async () => {
    await attentionQueueService.list({ workspaceId: "1" })
    expect(mocks.queueList).toHaveBeenCalledWith({
      where: { workspaceId: "1" },
      with: { destinations: true },
      orderBy: { createdAt: "asc" },
    })
  })

  test("deletes only the queue configuration and leaves the team untouched", async () => {
    mocks.deleteWhere.mockReturnValue({ returning: mocks.returning })
    await attentionQueueService.delete({ workspaceId: "1", id: "10" })
    expect(mocks.tx.delete).toHaveBeenCalledExactlyOnceWith(attentionQueueModel)
    expect(mocks.deleteWhere).toHaveBeenCalledExactlyOnceWith({
      and: [
        { column: attentionQueueModel.workspaceId, value: "1" },
        { column: attentionQueueModel.id, value: "10" },
      ],
    })
  })

  test("blocks deleting a queue still restricted by a conversation type", async () => {
    mocks.linkedQueueFind.mockResolvedValue({ id: "40" })
    await expect(
      attentionQueueService.delete({ workspaceId: "1", id: "10" }),
    ).rejects.toMatchObject({ code: "queueInUse" })
    expect(mocks.tx.delete).not.toHaveBeenCalled()
  })

  test("creates an empty team and its queue in one transaction then invalidates and audits", async () => {
    await attentionQueueService.createWithNewTeam({
      workspaceId: "1",
      data: {
        queueId: "support",
        settings: { ...defaults, name: " Support " },
      },
    })
    expect(mocks.transaction).toHaveBeenCalledOnce()
    expect(mocks.tx.insert).toHaveBeenCalledWith(inboxTeamModel)
    expect(mocks.tx.insert).toHaveBeenCalledWith(attentionQueueModel)
    expect(mocks.tx.insert).not.toHaveBeenCalledWith(inboxTeamMemberModel)
    const team = mocks.values.mock.calls[0]?.[0] as unknown as {
      id: string
      name: string
      workspaceId: string
    }
    expect(team).toEqual({
      id: expect.any(String),
      name: "Support",
      workspaceId: "1",
    })
    expect(mocks.values).toHaveBeenCalledWith(
      expect.objectContaining({
        inboxTeamId: team.id,
        workspaceId: "1",
        name: "Support",
      }),
    )
    expect(invalidateCacheByTags).toHaveBeenCalledWith([
      "inbox-teams",
      "inbox-teams:1",
    ])
    expect(dispatchAuditRecord).toHaveBeenCalledWith({
      action: "create",
      detail: `created a new team (#${team.id})`,
    })
  })

  test("does not invalidate or audit when queue creation rolls back", async () => {
    mocks.returning.mockRejectedValue(new Error("duplicate queue ID"))
    await expect(
      attentionQueueService.createWithNewTeam({
        workspaceId: "1",
        data: { queueId: "support", settings: defaults },
      }),
    ).rejects.toThrow("duplicate queue ID")
    expect(mocks.transaction).toHaveBeenCalledOnce()
    expect(invalidateCacheByTags).not.toHaveBeenCalled()
    expect(dispatchAuditRecord).not.toHaveBeenCalled()
  })

  test.each([
    "cache",
    "audit",
    "both",
  ])("returns the committed queue when the %s side effect fails", async (failure) => {
    const error = new Error("Secondary service unavailable")
    if (failure !== "audit") {
      vi.mocked(invalidateCacheByTags).mockRejectedValueOnce(error)
    }
    if (failure !== "cache") {
      vi.mocked(dispatchAuditRecord).mockRejectedValueOnce(error)
    }
    mocks.transaction.mockImplementationOnce(async (callback) => {
      const result = await callback(mocks.tx)
      expect(invalidateCacheByTags).not.toHaveBeenCalled()
      expect(dispatchAuditRecord).not.toHaveBeenCalled()
      return result
    })

    await expect(
      attentionQueueService.createWithNewTeam({
        workspaceId: "1",
        data: { queueId: "support", settings: defaults },
      }),
    ).resolves.toEqual({ id: "10", queueId: "support" })

    expect(mocks.transaction).toHaveBeenCalledOnce()
    expect(invalidateCacheByTags).toHaveBeenCalledOnce()
    expect(dispatchAuditRecord).toHaveBeenCalledOnce()
    expect(logger.warn).toHaveBeenCalledTimes(failure === "both" ? 2 : 1)
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ err: error, workspaceId: "1", queueId: "10" }),
      expect.any(String),
    )
  })

  test("rejects malformed creation before starting a transaction", async () => {
    await expect(
      attentionQueueService.createWithNewTeam({
        workspaceId: "1",
        data: { queueId: "", settings: defaults },
      }),
    ).rejects.toThrow("Invalid queue configuration")
    await expect(
      attentionQueueService.create({
        workspaceId: "1",
        data: { queueId: "", inboxTeamId: "5", settings: defaults },
      }),
    ).rejects.toThrow("Invalid queue configuration")
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  test("reports missing queues during find, update and delete", async () => {
    mocks.queueFind.mockResolvedValue(undefined)
    mocks.returning.mockResolvedValue([])
    await expect(
      attentionQueueService.find({ workspaceId: "1", id: "10" }),
    ).rejects.toThrow("Queue not found")
    await expect(
      attentionQueueService.update({
        workspaceId: "1",
        id: "10",
        settings: defaults,
      }),
    ).rejects.toThrow("Queue not found")
    mocks.deleteWhere.mockReturnValue({ returning: mocks.returning })
    await expect(
      attentionQueueService.delete({ workspaceId: "1", id: "10" }),
    ).rejects.toThrow("Queue not found")
  })
})

describe("inboxTeamService queue protection", () => {
  test("blocks deletion of a linked team with an actionable message", async () => {
    mocks.queueFind.mockResolvedValue({ id: "10" })
    await expect(
      inboxTeamService.delete({ workspaceId: "1", ids: ["5"] }),
    ).rejects.toThrow("Remove the linked queue configuration")
    expect(mocks.queueFind).toHaveBeenCalledWith({
      where: { workspaceId: "1", inboxTeamId: { in: ["5"] } },
      columns: { id: true },
    })
    expect(mocks.tx.delete).not.toHaveBeenCalled()
  })

  test("maps the foreign-key race to the same actionable error", async () => {
    mocks.deleteWhere.mockRejectedValue({
      cause: {
        code: "23503",
        constraint: "AttentionQueue_inboxTeamId_workspaceId_fkey",
      },
    })
    await expect(
      inboxTeamService.delete({ workspaceId: "1", ids: ["5"] }),
    ).rejects.toThrow("Remove the linked queue configuration")
  })
})
