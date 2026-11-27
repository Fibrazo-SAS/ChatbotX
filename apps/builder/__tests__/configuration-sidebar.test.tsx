// @vitest-environment jsdom

import type { WorkspaceMemberPermissions } from "@chatbotx.io/database/partials"
import { SidebarProvider } from "@chatbotx.io/ui/components/ui/sidebar"
import { act, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { AppSidebar } from "../src/components/app-sidebar"
import { NavMain } from "../src/components/nav-main"

const navigation = vi.hoisted(() => ({ pathname: "/space/1/dashboard" }))

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
}))
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: ComponentProps<"a">) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}))
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}))
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: { useSession: () => ({ data: null }) },
}))
vi.mock("@/components/nav-help", () => ({ NavHelp: () => null }))
vi.mock("@/components/nav-user", () => ({ NavUser: () => null }))
vi.mock("@/components/nav-usage", () => ({ NavUsage: () => null }))
vi.mock("@/components/workspace-switcher", () => ({
  WorkspaceSwitcher: () => null,
}))

describe("configuration sidebar", () => {
  let container: HTMLDivElement
  let root: Root

  const renderSidebar = (
    permissions: Partial<WorkspaceMemberPermissions>,
    options: { collapsed?: boolean; deletion?: boolean } = {},
  ) => {
    act(() => {
      root.render(
        <SidebarProvider defaultOpen={!options.collapsed} persist={false}>
          <AppSidebar
            allWorkspaces={[]}
            permissions={permissions as WorkspaceMemberPermissions}
            quota={{
              metrics: [],
              planName: null,
              planStatus: null,
              trialEndsAt: null,
            }}
            scheduledForDeletion={options.deletion}
            workspaceId="1"
          />
        </SidebarProvider>,
      )
    })
  }

  const group = () =>
    container.querySelector<HTMLButtonElement>(
      'button[aria-label="settings.sidebarGroup"]',
    )
  const clickGroup = () => act(() => group()?.click())

  beforeEach(() => {
    navigation.pathname = "/space/1/dashboard"
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 1024,
    })
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  test("groups the original links after variables and expands for settings routes", () => {
    navigation.pathname = "/space/1/settings/chat"
    renderSidebar({ superAdmin: true })
    expect(group()?.getAttribute("aria-expanded")).toBe("true")
    expect(
      container
        .querySelector('a[href="/space/1/settings/general"]')
        ?.getAttribute("aria-current"),
    ).toBe("location")
    expect(
      container.querySelector('a[href="/space/1/business-hours"]'),
    ).not.toBeNull()
    expect(container.textContent).toContain(
      "settings.sidebarGeneralDescription",
    )
    expect(container.textContent).toContain("settings.sidebarHoursDescription")
    const variables = container.querySelector('a[href="/space/1/variables"]')
    expect(variables?.closest("li")?.nextElementSibling).toBe(
      group()?.closest("li"),
    )
    clickGroup()
    expect(group()?.getAttribute("aria-expanded")).toBe("false")
    clickGroup()
    expect(group()?.getAttribute("aria-expanded")).toBe("true")
  })

  test("filters each child independently and hides an empty group", () => {
    renderSidebar({ flows: true })
    clickGroup()
    expect(
      container.querySelector('a[href="/space/1/business-hours"]'),
    ).not.toBeNull()
    expect(
      container.querySelector('a[href="/space/1/settings/general"]'),
    ).toBeNull()
    renderSidebar({})
    expect(group()).toBeNull()
  })

  test("opens for hours after navigating from another route", () => {
    renderSidebar({ flows: true })
    expect(group()?.getAttribute("aria-expanded")).toBe("false")
    navigation.pathname = "/space/1/business-hours"
    renderSidebar({ flows: true })
    expect(group()?.getAttribute("aria-expanded")).toBe("true")
    expect(
      container
        .querySelector('a[href="/space/1/business-hours"]')
        ?.getAttribute("aria-current"),
    ).toBe("page")
  })

  test("preserves the settings exception during scheduled deletion", () => {
    navigation.pathname = "/space/1/settings/general"
    renderSidebar({ superAdmin: true }, { deletion: true })
    expect(
      container.querySelector('a[href="/space/1/settings/general"]'),
    ).not.toBeNull()
    expect(
      container.querySelector('a[href="/space/1/business-hours"]'),
    ).toBeNull()
    expect(
      container.querySelector(
        '[data-sidebar="menu-sub-button"][aria-disabled="true"]',
      )?.textContent,
    ).toContain("businessHours.sidebarTitle")
  })

  test("expands the icon rail before revealing its children", () => {
    renderSidebar({ superAdmin: true }, { collapsed: true })
    expect(group()?.getAttribute("aria-expanded")).toBe("false")
    clickGroup()
    expect(
      container
        .querySelector('[data-slot="sidebar"]')
        ?.getAttribute("data-state"),
    ).toBe("expanded")
    expect(group()?.getAttribute("aria-expanded")).toBe("true")
    expect(
      container.querySelector('a[href="/space/1/business-hours"]'),
    ).not.toBeNull()
  })

  test("keeps disclosure usable on mobile even when desktop preference is collapsed", () => {
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 375,
    })
    const item = {
      title: "Configuration",
      url: "",
      items: [{ title: "Hours", url: "/space/1/business-hours" }],
    }
    act(() => {
      root.render(
        <SidebarProvider defaultOpen={false} persist={false}>
          <NavMain items={[item]} />
        </SidebarProvider>,
      )
    })
    const button = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Configuration"]',
    )
    act(() => button?.click())
    expect(button?.getAttribute("aria-expanded")).toBe("true")
    expect(
      container.querySelector('a[href="/space/1/business-hours"]'),
    ).not.toBeNull()
  })
})
