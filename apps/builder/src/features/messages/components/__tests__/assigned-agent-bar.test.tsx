// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, test } from "vitest"
import { AssignedAgentBar } from "../assigned-agent-bar"

test("renders readable blocking text without interactive send controls", () => {
  const container = document.createElement("div")
  const root = createRoot(container)
  act(() =>
    root.render(
      <AssignedAgentBar
        body="Take it again to reply"
        title="Advisor took chat"
      />,
    ),
  )
  expect(container.textContent).toContain("Advisor took chat")
  expect(container.textContent).toContain("Take it again to reply")
  expect(container.querySelector("button, input, textarea")).toBeNull()
  expect(container.firstElementChild?.getAttribute("aria-live")).toBe("polite")
  act(() => root.unmount())
})
