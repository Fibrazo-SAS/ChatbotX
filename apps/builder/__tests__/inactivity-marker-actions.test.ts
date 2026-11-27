// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  list: vi.fn(),
  membership: vi.fn(),
  readonly: false,
}))
vi.mock("server-only", () => ({}))
vi.mock("@chatbotx.io/business", () => ({
  inactivityMarkerService: { save: mocks.save, list: mocks.list },
}))
vi.mock("@/lib/auth/utils", () => ({
  getCurrentUserAndTargetWorkspace: mocks.membership,
}))
vi.mock("@/lib/auth/permission-routes", () => ({
  hasWorkspacePermission: (permissions: { superAdmin?: boolean }) =>
    permissions.superAdmin === true,
}))
vi.mock("next-intl/server", () => ({
  getTranslations: async () => () => "Super admin required",
}))
vi.mock("@/lib/safe-action", () => ({
  workspaceActionClient: {
    bindArgsSchemas(bound: { parse: (input: unknown) => unknown }[]) {
      return {
        inputSchema(schema: { parse: (input: unknown) => unknown }) {
          return {
            action(handler: (input: unknown) => unknown) {
              return async (workspaceId: unknown, input: unknown) => {
                const workspace = bound[0].parse(workspaceId)
                if (mocks.readonly) {
                  throw new Error("Workspace is read-only")
                }
                return {
                  data: await handler({
                    bindArgsParsedInputs: [workspace],
                    parsedInput: schema.parse(input),
                  }),
                }
              }
            },
          }
        },
      }
    },
  },
}))

import { saveInactivityMarkerAction } from "../src/features/inactivity-markers/actions"
import { InactivityMarkerSettings } from "../src/features/inactivity-markers/inactivity-marker-settings"
import { listInactivityMarkers } from "../src/features/inactivity-markers/queries"

const settings = {
  countryCode: "CO",
  mode: "user" as const,
  graySeconds: null,
  greenSeconds: 0,
  yellowSeconds: 150,
  redSeconds: 240,
}
beforeEach(() => {
  vi.clearAllMocks()
  mocks.readonly = false
  mocks.membership.mockResolvedValue({
    targetWorkspaceMember: { permissions: { superAdmin: true } },
  })
  mocks.save.mockResolvedValue(settings)
  mocks.list.mockResolvedValue([settings])
})

describe("workspace marker action and server reads", () => {
  test("binds the authorized workspace and returns only the saved settings", async () => {
    await expect(
      saveInactivityMarkerAction.bind(null, "10")(settings),
    ).resolves.toEqual({ data: { settings } })
    expect(mocks.membership).toHaveBeenCalledWith("10")
    expect(mocks.save).toHaveBeenCalledWith({ workspaceId: "10", settings })
  })
  test.each([
    null,
    { targetWorkspaceMember: { permissions: {} } },
    { targetWorkspaceMember: { permissions: { superAdmin: false } } },
  ])("denies writes and reads without workspace superAdmin: %j", async (member) => {
    mocks.membership.mockResolvedValue(member)
    await expect(saveInactivityMarkerAction("11", settings)).rejects.toThrow(
      "Super admin required",
    )
    await expect(listInactivityMarkers({ workspaceId: "11" })).rejects.toThrow(
      "Super admin required",
    )
    expect(mocks.save).not.toHaveBeenCalled()
    expect(mocks.list).not.toHaveBeenCalled()
  })
  test("uses the same scoped guard for server fetching", async () => {
    await expect(listInactivityMarkers({ workspaceId: "11" })).resolves.toEqual(
      [settings],
    )
    expect(mocks.membership).toHaveBeenCalledWith("11")
    expect(mocks.list).toHaveBeenCalledWith({ workspaceId: "11" })
  })
  test.each([
    150, 149,
  ])("rejects red %s on the server without persistence", async (redSeconds) => {
    await expect(
      saveInactivityMarkerAction("10", { ...settings, redSeconds }),
    ).rejects.toThrow()
    expect(mocks.save).not.toHaveBeenCalled()
  })
  test.each([
    "0",
    "-1",
    "99999999999999999999999",
    "abc",
  ])("rejects malformed workspace %s", async (workspaceId) => {
    await expect(
      saveInactivityMarkerAction(workspaceId, settings),
    ).rejects.toThrow()
    await expect(listInactivityMarkers({ workspaceId })).rejects.toThrow()
    expect(mocks.save).not.toHaveBeenCalled()
    expect(mocks.list).not.toHaveBeenCalled()
  })
  test("does not accept a workspace ID smuggled in the payload", async () => {
    await expect(
      saveInactivityMarkerAction("10", {
        ...settings,
        workspaceId: "11",
      } as typeof settings),
    ).rejects.toThrow()
    expect(mocks.save).not.toHaveBeenCalled()
  })
  test("retains the mutation client's read-only guard", async () => {
    mocks.readonly = true
    await expect(saveInactivityMarkerAction("10", settings)).rejects.toThrow(
      "read-only",
    )
    expect(mocks.save).not.toHaveBeenCalled()
  })
  test("propagates write errors instead of acknowledging success", async () => {
    mocks.save.mockRejectedValue(new Error("write failed"))
    await expect(saveInactivityMarkerAction("10", settings)).rejects.toThrow(
      "write failed",
    )
  })
  test("provides an autonomous server-fetch/client boundary for the parent", async () => {
    const component = await InactivityMarkerSettings({
      workspaceId: "10",
      initialCountryCode: "CO",
    })
    expect(component.props).toMatchObject({
      workspaceId: "10",
      initialCountryCode: "CO",
      initialSettings: [settings],
    })
    expect(component.key).toBe("10")
  })
})
