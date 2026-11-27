import {
  conversationTypeModel,
  conversationTypeQueueModel,
} from "@chatbotx.io/database/schema"
import { getTableConfig } from "drizzle-orm/pg-core"
import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => {
  const queueList = vi.fn()
  const typeList = vi.fn()
  const returning = vi.fn()
  const values = vi.fn(() => ({ returning }))
  const where = vi.fn(() => ({ returning }))
  const set = vi.fn(() => ({ where }))
  const deleteWhere = vi.fn(() => ({ returning }))
  const tx = {
    query: {
      attentionQueueModel: { findMany: queueList },
      conversationTypeModel: { findMany: typeList },
    },
    insert: vi.fn(() => ({ values })),
    update: vi.fn(() => ({ set })),
    delete: vi.fn(() => ({ where: deleteWhere })),
  }
  return {
    queueList,
    typeList,
    returning,
    values,
    where,
    set,
    deleteWhere,
    tx,
    transaction: vi.fn((callback: (client: typeof tx) => unknown) =>
      callback(tx),
    ),
  }
})

vi.mock("@chatbotx.io/database/client", () => ({
  db: { ...mocks.tx, transaction: mocks.transaction },
  and: (...values: unknown[]) => ({ and: values }),
  eq: (column: unknown, value: unknown) => ({ column, value }),
  inArray: (column: unknown, value: unknown) => ({ column, value }),
  isUniqueViolationError: (error: { code?: string }) => error?.code === "23505",
  isForeignKeyViolationError: (error: { code?: string }) =>
    error?.code === "23503",
}))
vi.mock("@chatbotx.io/redis", () => ({
  invalidateCacheByTags: vi.fn(),
}))
vi.mock("../src/audit/dispatcher", () => ({
  dispatchAuditRecord: vi.fn(),
}))

import {
  ConversationTypeException,
  conversationTypeService,
} from "../src/conversation-type/service"

const settings = {
  name: "Support",
  condition: null,
  queueMode: "specific" as const,
  queueIds: ["20"],
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.queueList.mockResolvedValue([{ id: "20" }])
  mocks.typeList.mockResolvedValue([])
  mocks.returning.mockResolvedValue([{ id: "10", typeId: "Support Type" }])
  mocks.deleteWhere.mockReturnValue({ returning: mocks.returning })
})

describe("conversation type service", () => {
  test("creates a type and queue links atomically with workspace scoping", async () => {
    await conversationTypeService.create({
      workspaceId: "1",
      data: { typeId: " Support Type ", settings },
    })
    expect(mocks.transaction).toHaveBeenCalledOnce()
    expect(mocks.queueList).toHaveBeenCalledWith({
      where: { workspaceId: "1", id: { in: ["20"] } },
      columns: { id: true },
    })
    expect(mocks.values).toHaveBeenCalledWith({
      workspaceId: "1",
      typeId: "Support Type",
      name: "Support",
      segment: "none",
      condition: null,
      queueMode: "specific",
    })
    expect(mocks.values).toHaveBeenCalledWith([
      { workspaceId: "1", conversationTypeId: "10", attentionQueueId: "20" },
    ])
  })

  test("persists the selected segment without treating it as an evaluated condition", async () => {
    await conversationTypeService.create({
      workspaceId: "1",
      data: {
        typeId: "residential",
        settings: { ...settings, segment: "residentialCustomers" },
      },
    })
    expect(mocks.values).toHaveBeenCalledWith(
      expect.objectContaining({
        segment: "residentialCustomers",
        condition: null,
      }),
    )
    await expect(
      conversationTypeService.create({
        workspaceId: "1",
        data: {
          typeId: "invalid-segment",
          settings: { ...settings, segment: "contactTag" },
        } as never,
      }),
    ).rejects.toMatchObject({ reason: "invalid" })
  })

  test("allows all queues without inserting links", async () => {
    await conversationTypeService.create({
      workspaceId: "1",
      data: {
        typeId: "all",
        settings: { ...settings, queueMode: "all", queueIds: [] },
      },
    })
    expect(mocks.queueList).not.toHaveBeenCalled()
    expect(mocks.tx.insert).toHaveBeenCalledExactlyOnceWith(
      conversationTypeModel,
    )
  })

  test("rejects a queue from another workspace before writing", async () => {
    mocks.queueList.mockResolvedValue([])
    await expect(
      conversationTypeService.create({
        workspaceId: "1",
        data: { typeId: "support", settings },
      }),
    ).rejects.toMatchObject({ reason: "queue" })
    expect(mocks.tx.insert).not.toHaveBeenCalled()
  })

  test("rejects unsupported conditions, empty IDs and ambiguous restrictions", async () => {
    for (const data of [
      { typeId: " ", settings },
      { typeId: "support", settings: { ...settings, condition: "tag:1" } },
      {
        typeId: "support",
        settings: { ...settings, queueIds: ["20", "20"] },
      },
      { typeId: "support", settings: { ...settings, queueMode: "all" } },
    ]) {
      await expect(
        conversationTypeService.create({ workspaceId: "1", data } as never),
      ).rejects.toMatchObject({ reason: "invalid" })
    }
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  test("locks the type before replacing links and never changes the readable ID", async () => {
    await conversationTypeService.update({
      workspaceId: "1",
      id: "10",
      settings,
    })
    expect(mocks.set).toHaveBeenCalledWith({
      name: "Support",
      segment: "none",
      condition: null,
      queueMode: "specific",
    })
    expect(mocks.set.mock.calls[0]?.[0]).not.toHaveProperty("typeId")
    expect(mocks.where).toHaveBeenCalledWith({
      and: [
        { column: conversationTypeModel.workspaceId, value: "1" },
        { column: conversationTypeModel.id, value: "10" },
      ],
    })
    expect(mocks.tx.update.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.tx.delete.mock.invocationCallOrder[0],
    )
    expect(mocks.tx.delete).toHaveBeenCalledWith(conversationTypeQueueModel)
  })

  test("keeps an empty specific restriction instead of broadening to all", async () => {
    await conversationTypeService.update({
      workspaceId: "1",
      id: "10",
      settings: { ...settings, queueIds: [] },
    })
    expect(mocks.set).toHaveBeenCalledWith(
      expect.objectContaining({ queueMode: "specific" }),
    )
    expect(mocks.tx.insert).not.toHaveBeenCalled()
  })

  test("rejects a readable-ID change and invalid database identifiers", async () => {
    await expect(
      conversationTypeService.update({
        workspaceId: "1",
        id: "10",
        settings: { ...settings, typeId: "changed" },
      } as never),
    ).rejects.toMatchObject({ reason: "invalid" })
    await expect(
      conversationTypeService.update({
        workspaceId: "1",
        id: "invalid",
        settings,
      }),
    ).rejects.toMatchObject({ reason: "invalid" })
    await expect(
      conversationTypeService.list({ workspaceId: "9223372036854775808" }),
    ).rejects.toMatchObject({ reason: "invalid" })
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  test("scopes list reads and returns actual queue links", async () => {
    await conversationTypeService.list({ workspaceId: "1" })
    expect(mocks.typeList).toHaveBeenCalledWith({
      where: { workspaceId: "1" },
      with: { queues: true },
      orderBy: { createdAt: "asc", id: "asc" },
    })
  })

  test("rolls back missing types without replacing links", async () => {
    mocks.returning.mockResolvedValue([])
    await expect(
      conversationTypeService.update({ workspaceId: "1", id: "10", settings }),
    ).rejects.toMatchObject({ reason: "missing" })
    expect(mocks.tx.delete).not.toHaveBeenCalled()
    await expect(
      conversationTypeService.create({
        workspaceId: "1",
        data: { typeId: "support", settings },
      }),
    ).rejects.toMatchObject({ reason: "missing" })
  })

  test("maps unique and FK races without hiding unexpected errors", async () => {
    mocks.returning.mockRejectedValue({ code: "23505" })
    await expect(
      conversationTypeService.create({
        workspaceId: "1",
        data: { typeId: "support", settings },
      }),
    ).rejects.toMatchObject({ reason: "duplicate" })
    mocks.returning.mockRejectedValue({ code: "23503" })
    await expect(
      conversationTypeService.update({ workspaceId: "1", id: "10", settings }),
    ).rejects.toMatchObject({ reason: "queue" })
    mocks.returning.mockRejectedValue(new Error("connection failed"))
    await expect(
      conversationTypeService.update({ workspaceId: "1", id: "10", settings }),
    ).rejects.toThrow("connection failed")
  })

  test("deletes only explicitly selected workspace types in one transaction", async () => {
    mocks.returning.mockResolvedValue([{ id: "10" }, { id: "11" }])
    await conversationTypeService.deleteMany({
      workspaceId: "1",
      ids: ["10", "11"],
    })
    expect(mocks.tx.delete).toHaveBeenCalledExactlyOnceWith(
      conversationTypeModel,
    )
    expect(mocks.deleteWhere).toHaveBeenCalledWith({
      and: [
        { column: conversationTypeModel.workspaceId, value: "1" },
        { column: conversationTypeModel.id, value: ["10", "11"] },
      ],
    })
  })

  test("rejects empty, duplicate, foreign and stale bulk selections atomically", async () => {
    for (const ids of [[], ["10", "10"], ["bad"]]) {
      await expect(
        conversationTypeService.deleteMany({ workspaceId: "1", ids }),
      ).rejects.toMatchObject({ reason: "invalid" })
    }
    expect(mocks.transaction).not.toHaveBeenCalled()
    await expect(
      conversationTypeService.deleteMany({
        workspaceId: "1",
        ids: ["10", "11"],
      }),
    ).rejects.toMatchObject({ reason: "missing" })
    expect(mocks.transaction).toHaveBeenCalledOnce()
  })

  test("reports dependent types and propagates other delete failures", async () => {
    mocks.returning.mockRejectedValue({ code: "23503" })
    await expect(
      conversationTypeService.deleteMany({ workspaceId: "1", ids: ["10"] }),
    ).rejects.toMatchObject({ reason: "inUse" })
    mocks.returning.mockRejectedValue(new Error("unavailable"))
    await expect(
      conversationTypeService.deleteMany({ workspaceId: "1", ids: ["10"] }),
    ).rejects.toThrow("unavailable")
    expect(new ConversationTypeException("invalid")).toBeInstanceOf(Error)
  })
})

test("schema prevents cross-workspace links and referenced-queue deletion", () => {
  const typeConfig = getTableConfig(conversationTypeModel)
  expect(
    typeConfig.indexes.some(
      (index) =>
        index.config.unique &&
        index.config.name === "ConversationType_workspaceId_typeId_key",
    ),
  ).toBe(true)
  expect(typeConfig.checks.map((check) => check.name)).toContain(
    "ConversationType_condition_check",
  )
  expect(typeConfig.checks.map((check) => check.name)).toContain(
    "ConversationType_segment_check",
  )
  const links = getTableConfig(conversationTypeQueueModel)
  const queueFK = links.foreignKeys.find(
    (fk) => fk.getName() === "ConversationTypeQueue_queue_workspace_fkey",
  )
  expect(queueFK?.onDelete).toBe("no action")
  expect(queueFK?.reference().columns.map((column) => column.name)).toEqual([
    "attentionQueueId",
    "workspaceId",
  ])
  expect(
    links.foreignKeys.find(
      (fk) => fk.getName() === "ConversationTypeQueue_type_workspace_fkey",
    )?.onDelete,
  ).toBe("cascade")
})
