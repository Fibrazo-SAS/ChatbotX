import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => {
  const returning = vi.fn()
  const onConflictDoUpdate = vi.fn(() => ({ returning }))
  const values = vi.fn(() => ({ onConflictDoUpdate }))
  const findFirst = vi.fn()
  return { returning, values, onConflictDoUpdate, findFirst }
})

vi.mock("@chatbotx.io/database/client", () => ({
  db: {
    insert: vi.fn(() => ({ values: mocks.values })),
    query: { chatSettingsModel: { findFirst: mocks.findFirst } },
  },
}))

vi.mock("../src/logger", () => ({ logger: { warn: vi.fn() } }))

import { chatSettingsService } from "../src/chat-settings/service"

const DEFAULTS = {
  assignReplyToAgent: false,
  prioritizeFewerQueues: false,
  readOnlyOnReply: false,
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.findFirst.mockResolvedValue(undefined)
  mocks.values.mockImplementation(() => ({
    onConflictDoUpdate: mocks.onConflictDoUpdate,
  }))
  mocks.onConflictDoUpdate.mockImplementation(() => ({
    returning: mocks.returning,
  }))
  mocks.returning.mockResolvedValue([DEFAULTS])
})

describe("chatSettingsService", () => {
  test("returns legacy behavior for a workspace without a saved row", async () => {
    await expect(
      chatSettingsService.get({ workspaceId: "1" }),
    ).resolves.toEqual(DEFAULTS)
  })

  test("returns the stored row when present", async () => {
    mocks.findFirst.mockResolvedValue({
      assignReplyToAgent: true,
      prioritizeFewerQueues: false,
      readOnlyOnReply: true,
    })
    await expect(
      chatSettingsService.get({ workspaceId: "1" }),
    ).resolves.toEqual({
      assignReplyToAgent: true,
      prioritizeFewerQueues: false,
      readOnlyOnReply: true,
    })
  })

  test.each([
    ["assignReplyToAgent", "assignReplyToAgent"],
    ["prioritizeFewerQueues", "prioritizeFewerQueues"],
    ["readOnlyOnReply", "readOnlyOnReply"],
  ] as const)("upserts only the toggled field %s", async (field) => {
    mocks.returning.mockResolvedValue([{ ...DEFAULTS, [field]: true }])

    await chatSettingsService.setField({
      workspaceId: "1",
      field,
      enabled: true,
    })

    expect(mocks.values).toHaveBeenCalledWith({
      workspaceId: "1",
      [field]: true,
    })
    expect(mocks.onConflictDoUpdate).toHaveBeenCalledWith({
      target: [expect.anything()],
      set: { [field]: true },
    })
  })
})
