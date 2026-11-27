import type { DatabaseClient } from "@chatbotx.io/database/client"
import { inactivityMarkerSettingsSchema } from "@chatbotx.io/database/partials"
import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  insert: vi.fn(),
  values: vi.fn(),
  conflict: vi.fn(),
  returning: vi.fn(),
}))
vi.mock("@chatbotx.io/database/client", () => ({
  db: {
    query: { inactivityMarkerModel: { findMany: mocks.list } },
    insert: mocks.insert,
  },
}))
vi.mock("../src/base.service", () => ({ BaseService: class {} }))
vi.mock("@chatbotx.io/database/schema", () => ({
  inactivityMarkerModel: {
    workspaceId: "workspaceId",
    countryCode: "countryCode",
    mode: "mode",
    graySeconds: "graySeconds",
    greenSeconds: "greenSeconds",
    yellowSeconds: "yellowSeconds",
    redSeconds: "redSeconds",
  },
}))

import { inactivityMarkerService } from "../src/inactivity-marker/service"

const settings = {
  countryCode: "CO",
  mode: "either" as const,
  graySeconds: null,
  greenSeconds: 0,
  yellowSeconds: 150,
  redSeconds: 240,
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.insert.mockReturnValue({ values: mocks.values })
  mocks.values.mockReturnValue({ onConflictDoUpdate: mocks.conflict })
  mocks.conflict.mockReturnValue({ returning: mocks.returning })
  mocks.returning.mockResolvedValue([settings])
  mocks.list.mockResolvedValue([])
})

describe("inactivity marker schema", () => {
  test.each([0, -1, 150])("rejects red %s when yellow is 150", (redSeconds) => {
    expect(
      inactivityMarkerSettingsSchema.safeParse({ ...settings, redSeconds })
        .success,
    ).toBe(false)
  })
  test.each([
    -1,
    0.1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
  ])("rejects unsafe seconds %s", (value) => {
    for (const field of [
      "graySeconds",
      "greenSeconds",
      "yellowSeconds",
      "redSeconds",
    ]) {
      expect(
        inactivityMarkerSettingsSchema.safeParse({
          ...settings,
          [field]: value,
        }).success,
      ).toBe(false)
    }
  })
  test("accepts a safe upper bound and zero without inventing gray", () => {
    expect(
      inactivityMarkerSettingsSchema.parse({
        ...settings,
        redSeconds: Number.MAX_SAFE_INTEGER,
      }),
    ).toEqual({ ...settings, redSeconds: Number.MAX_SAFE_INTEGER })
  })
  test.each([
    "greenSeconds",
    "yellowSeconds",
    "redSeconds",
  ])("requires configured %s for enabled markers", (field) => {
    expect(
      inactivityMarkerSettingsSchema.safeParse({ ...settings, [field]: null })
        .success,
    ).toBe(false)
  })
  test.each([
    "ZZ",
    "unknown",
    "co",
    "",
  ])("rejects nonexistent country %s", (countryCode) => {
    expect(
      inactivityMarkerSettingsSchema.safeParse({ ...settings, countryCode })
        .success,
    ).toBe(false)
  })
  test("permits an explicit none configuration with all times unset", async () => {
    const empty = {
      countryCode: "AR",
      mode: "none" as const,
      graySeconds: null,
      greenSeconds: null,
      yellowSeconds: null,
      redSeconds: null,
    }
    mocks.returning.mockResolvedValue([empty])
    await expect(
      inactivityMarkerService.save({ workspaceId: "1", settings: empty }),
    ).resolves.toEqual(empty)
    expect(mocks.values).toHaveBeenCalledWith({ workspaceId: "1", ...empty })
  })
  test("rejects invalid ordering even when the marker is disabled", () => {
    expect(
      inactivityMarkerSettingsSchema.safeParse({
        ...settings,
        mode: "none",
        redSeconds: 150,
      }).success,
    ).toBe(false)
  })
})

describe("inactivity marker persistence", () => {
  test("loads only the requested workspace and leaves absent countries absent", async () => {
    await expect(
      inactivityMarkerService.list({ workspaceId: "10" }),
    ).resolves.toEqual([])
    expect(mocks.list).toHaveBeenCalledWith(
      expect.objectContaining({ where: { workspaceId: "10" } }),
    )
    expect(mocks.insert).not.toHaveBeenCalled()
  })
  test("atomically upserts only the selected workspace and country", async () => {
    await expect(
      inactivityMarkerService.save({ workspaceId: "10", settings }),
    ).resolves.toEqual(settings)
    expect(mocks.values).toHaveBeenCalledWith({
      workspaceId: "10",
      ...settings,
    })
    expect(mocks.conflict).toHaveBeenCalledWith({
      target: ["workspaceId", "countryCode"],
      set: settings,
    })
  })
  test("never updates another country or workspace when saving", async () => {
    await inactivityMarkerService.save({ workspaceId: "10", settings })
    await inactivityMarkerService.save({
      workspaceId: "11",
      settings: { ...settings, countryCode: "AR" },
    })
    expect(
      mocks.values.mock.calls.map(([value]) => [
        value.workspaceId,
        value.countryCode,
      ]),
    ).toEqual([
      ["10", "CO"],
      ["11", "AR"],
    ])
    expect(mocks.conflict.mock.calls[1][0].set).not.toHaveProperty(
      "workspaceId",
    )
  })
  test("rejects invalid settings before any write", async () => {
    await expect(
      inactivityMarkerService.save({
        workspaceId: "10",
        settings: { ...settings, redSeconds: 150 },
      }),
    ).rejects.toThrow()
    expect(mocks.insert).not.toHaveBeenCalled()
  })
  test("uses an injected transaction instead of the global client", async () => {
    const list = vi.fn().mockResolvedValue([settings])
    const insert = vi.fn().mockReturnValue({ values: mocks.values })
    const tx = {
      query: { inactivityMarkerModel: { findMany: list } },
      insert,
    } as unknown as DatabaseClient
    await expect(
      inactivityMarkerService.list({ workspaceId: "10", tx }),
    ).resolves.toEqual([settings])
    await inactivityMarkerService.save({ workspaceId: "10", settings, tx })
    expect(list).toHaveBeenCalled()
    expect(insert).toHaveBeenCalled()
    expect(mocks.insert).not.toHaveBeenCalled()
    expect(mocks.list).not.toHaveBeenCalled()
  })
  test("does not report persistence when the database returns no saved row", async () => {
    mocks.returning.mockResolvedValue([])
    await expect(
      inactivityMarkerService.save({ workspaceId: "10", settings }),
    ).rejects.toThrow("not persisted")
  })
  test("propagates a failed write", async () => {
    mocks.returning.mockRejectedValue(new Error("write failed"))
    await expect(
      inactivityMarkerService.save({ workspaceId: "10", settings }),
    ).rejects.toThrow("write failed")
  })
})
