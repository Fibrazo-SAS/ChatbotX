// @vitest-environment jsdom

import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { WorkspaceSidebarProvider } from "../src/components/workspace-sidebar-provider"

const navigation = vi.hoisted(() => ({ pathname: "/space/1/inbox" }))

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
}))

vi.mock("@chatbotx.io/ui/components/ui/sidebar", () => ({
  SidebarProvider: ({
    children,
    open,
    onOpenChange,
    persist,
  }: {
    children: ReactNode
    open: boolean
    onOpenChange: (open: boolean) => void
    persist: boolean
  }) => (
    <div data-open={open} data-persist={persist}>
      <button onClick={() => onOpenChange(!open)} type="button">
        Toggle
      </button>
      {children}
    </div>
  ),
}))

describe("WorkspaceSidebarProvider", () => {
  let container: HTMLDivElement
  let root: Root

  const render = () => {
    act(() => {
      root.render(
        <WorkspaceSidebarProvider defaultOpen={false}>
          Content
        </WorkspaceSidebarProvider>,
      )
    })
  }

  beforeEach(() => {
    navigation.pathname = "/space/1/inbox"
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  test("starts the inbox expanded without persistence and resets on remount", () => {
    render()
    expect(container.firstElementChild?.getAttribute("data-open")).toBe("true")
    expect(container.firstElementChild?.getAttribute("data-persist")).toBe(
      "false",
    )

    act(() => container.querySelector("button")?.click())
    expect(container.firstElementChild?.getAttribute("data-open")).toBe("false")

    act(() => root.unmount())
    root = createRoot(container)
    render()
    expect(container.firstElementChild?.getAttribute("data-open")).toBe("true")
  })

  test("keeps the workspace preference separate when navigating", () => {
    render()
    act(() => container.querySelector("button")?.click())

    navigation.pathname = "/space/1/flows"
    render()
    expect(container.firstElementChild?.getAttribute("data-open")).toBe("false")
    expect(container.firstElementChild?.getAttribute("data-persist")).toBe(
      "true",
    )
    act(() => container.querySelector("button")?.click())

    navigation.pathname = "/space/1/inbox"
    render()
    expect(container.firstElementChild?.getAttribute("data-open")).toBe("false")
    expect(container.firstElementChild?.getAttribute("data-persist")).toBe(
      "false",
    )

    navigation.pathname = "/space/1/flows"
    render()
    expect(container.firstElementChild?.getAttribute("data-open")).toBe("true")
  })
})
