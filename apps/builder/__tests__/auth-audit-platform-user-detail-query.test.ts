// @vitest-environment node

import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getCurrentUserId: vi.fn(),
  canManageAuthAuditPermissions: vi.fn(),
  findFirst: vi.fn(),
}))

vi.mock("@chatbotx.io/business", () => ({
  isPlatformSuperAdmin: (user: { isPlatformSuperAdmin: boolean }) =>
    user.isPlatformSuperAdmin,
  isSuperAdmin: () => false,
  userService: {
    canManageAuthAuditPermissions: mocks.canManageAuthAuditPermissions,
  },
}))
vi.mock("@chatbotx.io/database/client", () => ({
  db: { query: { userModel: { findFirst: mocks.findFirst } } },
}))
vi.mock("@/lib/auth/utils", () => ({
  getCurrentUserId: mocks.getCurrentUserId,
}))
vi.mock("next/navigation", () => ({
  forbidden: () => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;403")
  },
}))

const { getPlatformUserById } = await import(
  "../src/features/users/queries/get-platform-user-by-id"
)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getCurrentUserId.mockResolvedValue("admin")
  mocks.canManageAuthAuditPermissions.mockResolvedValue(true)
})

describe("platform user detail query", () => {
  test("denies direct calls from a user without admin permission", async () => {
    mocks.canManageAuthAuditPermissions.mockResolvedValue(false)
    await expect(getPlatformUserById("target")).rejects.toThrow(
      "NEXT_HTTP_ERROR_FALLBACK;403",
    )
    expect(mocks.findFirst).not.toHaveBeenCalled()
  })

  test("includes audit permission flags for the admin detail", async () => {
    mocks.findFirst.mockResolvedValue({
      id: "target",
      email: "target@example.com",
      authAuditView: true,
      authAuditExport: false,
      isPlatformSuperAdmin: false,
      workspaceMembers: [],
    })
    const result = await getPlatformUserById("target")
    expect(result).toEqual(
      expect.objectContaining({ authAuditView: true, authAuditExport: false }),
    )
    expect(mocks.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        columns: expect.objectContaining({
          authAuditView: true,
          authAuditExport: true,
        }),
      }),
    )
  })
})
