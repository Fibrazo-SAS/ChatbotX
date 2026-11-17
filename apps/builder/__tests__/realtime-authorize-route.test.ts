// @vitest-environment node

import { beforeEach, describe, expect, test, vi } from "vitest"

const { mockFindMembership, mockLogger } = vi.hoisted(() => ({
  mockFindMembership: vi.fn(),
  mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

vi.mock("@chatbotx.io/business", () => ({
  workspaceMemberService: { findMembership: mockFindMembership },
}))
vi.mock("@/env", () => ({
  env: { REALTIME_BROADCAST_SECRET: "realtime-secret-value" },
}))
vi.mock("@/lib/log", () => ({ logger: mockLogger }))

const { POST } = await import("../src/app/api/realtime/authorize/route")

const TOKEN = "realtime-secret-value"

const buildRequest = (
  payload: unknown,
  authorization = `Bearer ${TOKEN}`,
): Request =>
  new Request("https://builder.test/api/realtime/authorize", {
    method: "POST",
    headers: { authorization, "content-type": "application/json" },
    body: JSON.stringify(payload),
  })

beforeEach(() => {
  vi.resetAllMocks()
})

describe("POST /api/realtime/authorize", () => {
  test("rejects a request without the shared secret", async () => {
    const response = await POST(
      buildRequest({ userId: "u1", workspaceId: "w1" }, "Bearer wrong"),
    )

    expect(response.status).toBe(401)
    expect(mockFindMembership).not.toHaveBeenCalled()
  })

  test("allows an active member of the workspace", async () => {
    mockFindMembership.mockResolvedValue({
      workspace: { scheduledDeletionAt: null },
    })

    const response = await POST(
      buildRequest({ userId: "u1", workspaceId: "w1" }),
    )

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ allowed: true })
    expect(mockFindMembership).toHaveBeenCalledWith({
      userId: "u1",
      workspaceId: "w1",
    })
  })

  test("denies a user who is not a member", async () => {
    mockFindMembership.mockResolvedValue(undefined)

    const response = await POST(
      buildRequest({ userId: "u1", workspaceId: "w2" }),
    )

    await expect(response.json()).resolves.toEqual({ allowed: false })
  })

  test("denies a workspace scheduled for deletion", async () => {
    mockFindMembership.mockResolvedValue({
      workspace: { scheduledDeletionAt: new Date() },
    })

    const response = await POST(
      buildRequest({ userId: "u1", workspaceId: "w1" }),
    )

    await expect(response.json()).resolves.toEqual({ allowed: false })
  })

  test("fails closed when the membership lookup fails", async () => {
    mockFindMembership.mockRejectedValue(new Error("db down"))

    const response = await POST(
      buildRequest({ userId: "u1", workspaceId: "w1" }),
    )

    expect(response.status).toBe(503)
  })
})
