import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, test, vi } from "vitest"
import { useWidgetVisibility } from "@/features/integration-webchat/lib/use-receipts"

function Widget() {
  const open = useWidgetVisibility("https://customer.example/path")
  return <div>{open ? "open" : "closed"}</div>
}

describe("webchat widget parent visibility", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  test("accepts visibility only from the expected parent window and origin", async () => {
    const parent = { postMessage: vi.fn() }
    const other = { postMessage: vi.fn() }
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    vi.spyOn(window, "parent", "get").mockReturnValue(
      parent as unknown as Window,
    )
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(() => root.render(<Widget />))
    expect(container.textContent).toBe("closed")
    expect(parent.postMessage).toHaveBeenCalledWith(
      { type: "ahc:visibility-ready" },
      "https://customer.example",
    )

    const send = async (source: object, origin: string, open: boolean) => {
      await act(() =>
        window.dispatchEvent(
          new MessageEvent("message", {
            data: { type: "ahc:visibility", open, visible: true },
            origin,
            source: source as MessageEventSource,
          }),
        ),
      )
    }
    await send(other, "https://customer.example", true)
    await send(parent, "https://attacker.example", true)
    expect(container.textContent).toBe("closed")
    await send(parent, "https://customer.example", true)
    expect(container.textContent).toBe("open")
    await send(parent, "https://customer.example", false)
    expect(container.textContent).toBe("closed")
    await act(() => root.unmount())
    container.remove()
  })
})
