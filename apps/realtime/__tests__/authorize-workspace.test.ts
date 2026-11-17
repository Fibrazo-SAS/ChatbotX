import { afterEach, describe, expect, it, vi } from "vitest"

const { postMock } = vi.hoisted(() => ({
  postMock: vi.fn(),
}))

vi.mock("ky", async () => {
  const actual = await vi.importActual<typeof import("ky")>("ky")
  return {
    ...actual,
    default: { post: postMock },
  }
})

vi.mock("../src/env", () => ({
  env: {
    NEXT_PUBLIC_BUILDER_URL: "https://builder.example.com",
    REALTIME_BROADCAST_SECRET: "broadcast-secret-value",
  },
}))

vi.mock("../src/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn() },
}))

import { isWorkspaceMember } from "../src/lib/authorize-workspace"

const reply = (body: unknown) => ({ json: vi.fn().mockResolvedValue(body) })

afterEach(() => {
  postMock.mockReset()
})

describe("isWorkspaceMember", () => {
  it("authorizes against the builder with the shared secret", async () => {
    postMock.mockReturnValueOnce(reply({ allowed: true }))

    await expect(
      isWorkspaceMember({ userId: "u_1", workspaceId: "w_1" }),
    ).resolves.toBe(true)

    expect(postMock).toHaveBeenCalledWith(
      "https://builder.example.com/api/realtime/authorize",
      expect.objectContaining({
        headers: { Authorization: "Bearer broadcast-secret-value" },
        json: { userId: "u_1", workspaceId: "w_1" },
      }),
    )
  })

  it("denies a user who is not a member", async () => {
    postMock.mockReturnValueOnce(reply({ allowed: false }))

    await expect(
      isWorkspaceMember({ userId: "u_1", workspaceId: "w_2" }),
    ).resolves.toBe(false)
  })

  it("denies the connection when the builder cannot be reached", async () => {
    postMock.mockRejectedValueOnce(new Error("ECONNREFUSED"))

    await expect(
      isWorkspaceMember({ userId: "u_1", workspaceId: "w_1" }),
    ).resolves.toBe(false)
  })
})
