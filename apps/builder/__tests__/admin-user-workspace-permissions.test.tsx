// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { WorkspaceMembershipCard } from "@/features/users/components/workspace-membership-card"

const { execute } = vi.hoisted(() => ({ execute: vi.fn() }))

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}))
vi.mock("next-safe-action/hooks", () => ({
  useAction: () => ({ execute, isPending: false }),
}))
vi.mock("@/env", () => ({ isCommunity: () => false }))
vi.mock("@/features/users/actions/update-user-membership.action", () => ({
  updateUserMembershipAction: vi.fn(),
}))

const permissions = {
  superAdmin: false,
  analytics: false,
  flows: false,
  contacts: false,
  onlyAssignedContacts: false,
  emailAndPhone: false,
  broadcast: false,
  ecommerce: false,
}

const membership = (id: string) => ({
  id: `member-${id}`,
  workspaceId: id,
  workspace: { id, name: `Workspace ${id}` },
  role: "agent" as const,
  permissions: { ...permissions },
})

describe("admin user workspace permissions", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    execute.mockReset()
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
    act(() => {
      root.render(
        <>
          <WorkspaceMembershipCard
            membership={membership("one")}
            userId="user"
          />
          <WorkspaceMembershipCard
            membership={membership("two")}
            userId="user"
          />
        </>,
      )
    })
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  test("each workspace has distinct, correctly associated permission labels", () => {
    const controls = Array.from(container.querySelectorAll('[role="switch"]'))
    const ids = controls.map((control) => control.id)

    expect(ids.length).toBeGreaterThan(2)
    expect(new Set(ids).size).toBe(ids.length)

    const cards = Array.from(container.querySelectorAll("section"))
    for (const card of cards) {
      const labels = Array.from(card.querySelectorAll("label"))
      expect(labels.length).toBeGreaterThan(2)
      for (const label of labels) {
        expect(label.control).not.toBeNull()
        expect(card.contains(label.control)).toBe(true)
      }
    }
  })

  test.each([
    ["fields.permissions.analytics", "analytics"],
    ["platformAdmin.users.detail.workspaceSuperAdmin", "superAdmin"],
  ])("clicking %s changes only the selected workspace", (labelText, field) => {
    const cards = container.querySelectorAll("section")
    const firstLabel = Array.from(cards[0].querySelectorAll("label")).find(
      (label) => label.textContent === labelText,
    )
    const secondLabel = Array.from(cards[1].querySelectorAll("label")).find(
      (label) => label.textContent === labelText,
    )
    const firstControl = firstLabel?.control as HTMLInputElement | null
    const secondControl = secondLabel?.control as HTMLInputElement | null

    expect(firstControl?.checked).toBe(false)
    expect(secondControl?.checked).toBe(false)
    act(() => secondLabel?.click())

    expect(execute).toHaveBeenCalledTimes(1)
    expect(execute).toHaveBeenCalledWith({
      userId: "user",
      workspaceId: "two",
      role: "agent",
      permissions: { ...permissions, [field]: true },
    })
    expect(firstControl?.checked).toBe(false)
    expect(secondControl?.checked).toBe(true)
  })

  test("enabling super admin in both workspaces keeps the first one enabled", () => {
    const cards = container.querySelectorAll("section")
    const superAdminLabel = (index: number) =>
      Array.from(cards[index].querySelectorAll("label")).find(
        (label) =>
          label.textContent ===
          "platformAdmin.users.detail.workspaceSuperAdmin",
      )
    const firstControl = superAdminLabel(0)?.control as HTMLInputElement | null
    const secondControl = superAdminLabel(1)?.control as HTMLInputElement | null

    act(() => superAdminLabel(0)?.click())
    expect(execute).toHaveBeenLastCalledWith({
      userId: "user",
      workspaceId: "one",
      role: "agent",
      permissions: { ...permissions, superAdmin: true },
    })

    act(() => superAdminLabel(1)?.click())
    expect(execute).toHaveBeenLastCalledWith({
      userId: "user",
      workspaceId: "two",
      role: "agent",
      permissions: { ...permissions, superAdmin: true },
    })

    expect(firstControl?.checked).toBe(true)
    expect(secondControl?.checked).toBe(true)
  })

  test("enabling a Sysbrazo panel permission only saves that workspace", () => {
    const cards = container.querySelectorAll("section")
    const panelLabel = Array.from(cards[1].querySelectorAll("label")).find(
      (label) => label.textContent === "fields.permissions.runAutodiagnostic",
    )

    act(() => panelLabel?.click())

    expect(execute).toHaveBeenCalledTimes(1)
    expect(execute).toHaveBeenCalledWith({
      userId: "user",
      workspaceId: "two",
      role: "agent",
      permissions: { ...permissions, runAutodiagnostic: true },
    })
  })
})
