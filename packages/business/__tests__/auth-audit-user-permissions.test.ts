import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  update: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
}))

vi.mock("@chatbotx.io/database/client", () => ({
  db: {
    query: { userModel: { findFirst: mocks.findFirst } },
    update: mocks.update,
  },
  eq: (column: unknown, value: unknown) => ({ column, value }),
  and: (...clauses: unknown[]) => clauses,
}))

vi.mock("@chatbotx.io/database/schema", () => ({
  ROOT_TENANT_ID: "1",
  userModel: { id: "id", tenantId: "tenantId" },
  sessionModel: {},
}))

vi.mock("../src/enterprise/tenant/service", () => ({
  tenantService: { findByOwner: vi.fn() },
}))

vi.mock("../src/user/utils", () => ({
  isSuperAdmin: (user: { email: string }) => user.email === "root@example.com",
  isPlatformSuperAdmin: (user: {
    email: string
    isPlatformSuperAdmin: boolean
  }) => user.email === "root@example.com" || user.isPlatformSuperAdmin,
}))

const { userService } = await import("../src/user/service")

beforeEach(() => {
  vi.clearAllMocks()
  mocks.where.mockResolvedValue(undefined)
  mocks.set.mockReturnValue({ where: mocks.where })
  mocks.update.mockReturnValue({ set: mocks.set })
})

const user = {
  id: "22",
  tenantId: "1",
  email: "viewer@example.com",
  isPlatformSuperAdmin: false,
  authAuditView: false,
  authAuditExport: false,
  deactivatedAt: null,
}

describe("platform authentication audit access", () => {
  test("denies missing users and export-only users", async () => {
    mocks.findFirst.mockResolvedValueOnce(undefined).mockResolvedValueOnce({
      ...user,
      authAuditExport: true,
    })

    expect(await userService.canViewAuthAudit("missing")).toBe(false)
    expect(await userService.canExportAuthAudit(user.id)).toBe(false)
    expect(mocks.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: user.id, tenantId: "1" } }),
    )
  })

  test("requires both grants for an ordinary user and grants both to a super admin", async () => {
    mocks.findFirst
      .mockResolvedValueOnce({ ...user, authAuditView: true })
      .mockResolvedValueOnce({
        ...user,
        authAuditView: true,
        authAuditExport: true,
      })
      .mockResolvedValueOnce({ ...user, email: "root@example.com" })
      .mockResolvedValueOnce({ ...user, isPlatformSuperAdmin: true })

    expect(await userService.canViewAuthAudit(user.id)).toBe(true)
    expect(await userService.canExportAuthAudit(user.id)).toBe(true)
    expect(await userService.canViewAuthAudit(user.id)).toBe(true)
    expect(await userService.canExportAuthAudit(user.id)).toBe(true)
  })

  test("rejects deactivated users even if their flags are enabled", async () => {
    mocks.findFirst.mockResolvedValue({
      ...user,
      authAuditView: true,
      authAuditExport: true,
      deactivatedAt: new Date(),
    })

    expect(await userService.canViewAuthAudit(user.id)).toBe(false)
    expect(await userService.canExportAuthAudit(user.id)).toBe(false)
  })

  test("limits permission management to active root super admins", async () => {
    mocks.findFirst
      .mockResolvedValueOnce(user)
      .mockResolvedValueOnce({ ...user, isPlatformSuperAdmin: true })

    expect(await userService.canManageAuthAuditPermissions(user.id)).toBe(false)
    expect(await userService.canManageAuthAuditPermissions(user.id)).toBe(true)
    expect(mocks.findFirst).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ where: { id: user.id, tenantId: "1" } }),
    )
  })

  test("requires a fresh root super-admin actor before changing permissions", async () => {
    mocks.findFirst.mockResolvedValueOnce({ ...user, authAuditView: true })
    await expect(
      userService.updateAuthAuditPermissions({
        actorId: user.id,
        userId: "target",
        authAuditView: true,
      }),
    ).rejects.toThrow()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  test("updates only a root-tenant target", async () => {
    mocks.findFirst
      .mockResolvedValueOnce({ ...user, isPlatformSuperAdmin: true })
      .mockResolvedValueOnce({ id: "target" })
    await userService.updateAuthAuditPermissions({
      actorId: user.id,
      userId: "target",
      authAuditExport: true,
    })
    expect(mocks.findFirst).toHaveBeenNthCalledWith(2, {
      where: { id: "target", tenantId: "1" },
      columns: { id: true },
    })
    expect(mocks.set).toHaveBeenCalledWith({ authAuditExport: true })
    expect(mocks.where).toHaveBeenCalledWith([
      { column: "id", value: "target" },
      { column: "tenantId", value: "1" },
    ])
  })

  test("scopes Sysbrazo email lookup to the root tenant", async () => {
    await userService.findByEmail(" OTHER@EXAMPLE.COM ")
    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { email: "other@example.com", tenantId: "1" },
    })
  })
})
