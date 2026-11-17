import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  findByKey: vi.fn(),
  listVersions: vi.fn(),
}))

vi.mock("../src/bot-field/service", () => ({
  botFieldService: { findByKey: mocks.findByKey },
}))
vi.mock("../src/external-request/service", () => ({
  externalRequestService: { execute: mocks.execute },
}))
vi.mock("../src/flow-version/service", () => ({
  flowVersionService: { listLatestPublishedByWorkspace: mocks.listVersions },
}))

import { sysbrazoClientLookupService } from "../src/sysbrazo-client/service"

const input = {
  documentId: "12345678",
  sysbrazoClientId: "client/1",
  workspaceId: "workspace",
}

const ticket = (id: number, overrides = {}) => ({
  provider: "odoo",
  id: String(id),
  display_id: String(id),
  is_open: false,
  is_massive: false,
  ...overrides,
})

const response = (body: unknown, statusCode = 200) => ({
  responseBody: JSON.stringify(body),
  statusCode,
})

beforeEach(() => {
  vi.resetAllMocks()
  mocks.findByKey.mockResolvedValue(null)
  mocks.listVersions.mockResolvedValue([
    {
      nodes: [
        {
          stepType: "callApi",
          url: "https://sysbrazo.test/api/botmaker/client/by-document",
          headers: [{ key: "Authorization", value: "token" }],
        },
      ],
    },
  ])
})

describe("Sysbrazo ticket snapshot", () => {
  test("aggregates all pages and provider status, including tickets after the first 100", async () => {
    mocks.execute
      .mockResolvedValueOnce(
        response({
          items: Array.from({ length: 100 }, (_, id) => ticket(id)),
          total: 102,
          page: 1,
          per_page: 100,
          providers: [{ provider: "odoo", verified: true }],
        }),
      )
      .mockResolvedValueOnce(
        response({
          items: [
            ticket(100, { is_open: true, is_massive: true }),
            ticket(101, { is_open: true, display_id: null }),
          ],
          total: 102,
          page: 2,
          per_page: 100,
          providers: [{ provider: "odoo", verified: false }],
        }),
      )

    const result = await sysbrazoClientLookupService.getTicketSnapshot(input)

    expect(result).toMatchObject({
      hasOpenTicket: true,
      hasMassiveIncident: true,
      openTicketCount: 2,
      openTicketDisplayIds: ["100"],
      ticketStatusVerified: false,
      ticketStatusCheckedAt: expect.any(Date),
    })
    expect(mocks.execute).toHaveBeenCalledTimes(2)
    expect(mocks.execute.mock.calls[1][0]).toEqual({
      method: "GET",
      url: "https://sysbrazo.test/api/botmaker/client/client%2F1/tickets?page=2&per_page=100",
      headers: [{ key: "Authorization", value: "token" }],
    })
    expect(mocks.execute.mock.calls[1][1]).toEqual({ workspaceId: "workspace" })
  })

  test.each([
    undefined,
    null,
    [],
  ])("accepts optional providers %s on a valid response", async (providers) => {
    mocks.execute.mockResolvedValue(response({ items: [], providers }))
    const result = await sysbrazoClientLookupService.getTicketSnapshot(input)
    expect(result.ticketStatusVerified).toBe(true)
    expect(result.openTicketCount).toBe(0)
  })

  test("continues without optional pagination metadata after a full page", async () => {
    mocks.execute
      .mockResolvedValueOnce(
        response({ items: Array.from({ length: 100 }, (_, id) => ticket(id)) }),
      )
      .mockResolvedValueOnce(
        response({ items: [ticket(100, { is_open: true })] }),
      )
    const result = await sysbrazoClientLookupService.getTicketSnapshot(input)
    expect(result.openTicketDisplayIds).toEqual(["100"])
    expect(mocks.execute).toHaveBeenCalledTimes(2)
  })

  test("fails without a partial snapshot after 100 full pages without a total", async () => {
    mocks.execute.mockImplementation(() => {
      const page = mocks.execute.mock.calls.length
      return response({
        items: Array.from({ length: 100 }, (_, id) =>
          ticket((page - 1) * 100 + id, { is_open: true }),
        ),
      })
    })

    await expect(
      sysbrazoClientLookupService.getTicketSnapshot(input),
    ).rejects.toThrow("Sysbrazo tickets pagination limit exceeded")
    expect(mocks.execute).toHaveBeenCalledTimes(100)
  })

  test("accepts a complete snapshot at the page limit when total is known", async () => {
    mocks.execute.mockImplementation(() => {
      const page = mocks.execute.mock.calls.length
      return response({
        items: Array.from({ length: 100 }, (_, id) =>
          ticket((page - 1) * 100 + id),
        ),
        total: 10_000,
        page,
        per_page: 100,
      })
    })

    const result = await sysbrazoClientLookupService.getTicketSnapshot(input)
    expect(result.ticketStatusVerified).toBe(true)
    expect(mocks.execute).toHaveBeenCalledTimes(100)
  })

  test.each([
    null,
    {},
    { items: null },
    { items: [{}] },
    { items: [ticket(1, { is_open: "false" })] },
    { items: [ticket(1, { is_massive: null })] },
    { items: [ticket(1, { display_id: {} })] },
    { items: [], providers: {} },
    { items: [], providers: [{ provider: "odoo", verified: "true" }] },
  ])("rejects malformed response instead of verifying it: %j", async (body) => {
    mocks.execute.mockResolvedValue(response(body))
    await expect(
      sysbrazoClientLookupService.getTicketSnapshot(input),
    ).rejects.toThrow()
  })

  test("rejects an incomplete page and inconsistent metadata", async () => {
    mocks.execute.mockResolvedValue(
      response({ items: [], total: 101, page: 1 }),
    )
    await expect(
      sysbrazoClientLookupService.getTicketSnapshot(input),
    ).rejects.toThrow("Incomplete Sysbrazo tickets pagination")
    mocks.execute.mockResolvedValue(response({ items: [], total: 0, page: 2 }))
    await expect(
      sysbrazoClientLookupService.getTicketSnapshot(input),
    ).rejects.toThrow("Inconsistent Sysbrazo tickets pagination")
  })

  test("rejects repeated items and later page failures", async () => {
    const first = { items: Array.from({ length: 100 }, (_, id) => ticket(id)) }
    mocks.execute
      .mockResolvedValueOnce(response(first))
      .mockResolvedValueOnce(response({ items: [ticket(0)] }))
    await expect(
      sysbrazoClientLookupService.getTicketSnapshot(input),
    ).rejects.toThrow("Duplicate Sysbrazo ticket")
    mocks.execute
      .mockResolvedValueOnce(response(first))
      .mockResolvedValueOnce(response({}, 503))
    await expect(
      sysbrazoClientLookupService.getTicketSnapshot(input),
    ).rejects.toThrow("status 503")
  })

  test("rejects malformed items and changed totals on later pages", async () => {
    const items = Array.from({ length: 100 }, (_, id) => ticket(id))
    mocks.execute
      .mockResolvedValueOnce(response({ items, total: 101 }))
      .mockResolvedValueOnce(response({ items: [{}], total: 101 }))
    await expect(
      sysbrazoClientLookupService.getTicketSnapshot(input),
    ).rejects.toThrow()
    mocks.execute
      .mockResolvedValueOnce(response({ items, total: 101 }))
      .mockResolvedValueOnce(response({ items: [ticket(100)], total: 102 }))
    await expect(
      sysbrazoClientLookupService.getTicketSnapshot(input),
    ).rejects.toThrow("Inconsistent Sysbrazo tickets pagination")
  })
})
