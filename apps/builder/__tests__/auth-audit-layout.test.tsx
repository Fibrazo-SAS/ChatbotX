// @vitest-environment node

import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  canViewAuthAudit: vi.fn(),
  hasEnterpriseFeatures: vi.fn(),
  enforcePasswordCurrent: vi.fn(),
}))

vi.mock("@chatbotx.io/business", () => ({
  hasEnterpriseFeatures: mocks.hasEnterpriseFeatures,
  isPlatformSuperAdmin: (user: { isPlatformSuperAdmin: boolean }) =>
    user.isPlatformSuperAdmin,
  userService: { canViewAuthAudit: mocks.canViewAuthAudit },
}))
vi.mock("@/lib/auth/utils", () => ({ getCurrentUser: mocks.getCurrentUser }))
vi.mock("@/lib/auth/require-password-current", () => ({
  enforcePasswordCurrent: mocks.enforcePasswordCurrent,
}))
vi.mock("@/features/admin/components/admin-sidebar", () => ({
  AdminSidebar: () => null,
}))
vi.mock("@/features/manage/manage-layout", () => ({ ManageLayout: () => null }))
vi.mock("next/navigation", () => ({
  forbidden: () => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;403")
  },
}))

const { default: AuthAuditLayout } = await import(
  "../src/app/(audit-console)/admin/auditoria/layout"
)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getCurrentUser.mockResolvedValue({
    id: "viewer",
    isPlatformSuperAdmin: false,
  })
  mocks.canViewAuthAudit.mockResolvedValue(true)
})

describe("/admin/auditoria layout", () => {
  test("throws 403 before rendering the console for a revoked viewer", async () => {
    mocks.canViewAuthAudit.mockResolvedValue(false)
    await expect(AuthAuditLayout({ children: null })).rejects.toThrow(
      "NEXT_HTTP_ERROR_FALLBACK;403",
    )
    expect(mocks.hasEnterpriseFeatures).not.toHaveBeenCalled()
  })

  test("hides unrelated admin entries from a permitted audit-only viewer", async () => {
    const result = await AuthAuditLayout({ children: null })
    expect(result.props.sidebar.props).toEqual(
      expect.objectContaining({
        canViewAuthAudit: true,
        isPlatformSuperAdmin: false,
        showEnterpriseItems: false,
      }),
    )
    expect(mocks.hasEnterpriseFeatures).not.toHaveBeenCalled()
  })
})
