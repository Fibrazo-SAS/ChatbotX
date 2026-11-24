import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { ObservedMessage } from "@/features/integration-webchat/components/observed-message"
import type { MessageResourceWithRelations } from "@/features/messages/schema/resource"

let callback: IntersectionObserverCallback | undefined
const observe = vi.fn()
const unobserve = vi.fn()
const disconnect = vi.fn()

class TestEntry {
  get isVisible() {
    return true
  }
}
class TestObserver {
  constructor(handler: IntersectionObserverCallback) {
    callback = handler
  }
  observe = observe
  unobserve = unobserve
  disconnect = disconnect
}

const message = {
  id: "1",
  messageType: "outgoing",
  type: "message",
} as MessageResourceWithRelations

describe("webchat observed receipt visibility", () => {
  let container: HTMLDivElement
  let root: Root
  let visibility: "visible" | "hidden"
  const onRead = vi.fn()

  beforeEach(() => {
    callback = undefined
    visibility = "visible"
    vi.clearAllMocks()
    vi.stubGlobal("IntersectionObserver", TestObserver)
    vi.stubGlobal("IntersectionObserverEntry", TestEntry)
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    vi.spyOn(document, "visibilityState", "get").mockImplementation(
      () => visibility,
    )
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(() => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  const render = async (open: boolean) => {
    await act(() =>
      root.render(
        <ObservedMessage message={message} onRead={onRead} open={open}>
          hello
        </ObservedMessage>,
      ),
    )
  }
  const intersect = async (isVisible: boolean) => {
    await act(() =>
      callback?.(
        [
          {
            isIntersecting: true,
            intersectionRatio: 1,
            isVisible,
          } as unknown as IntersectionObserverEntry,
        ],
        {} as IntersectionObserver,
      ),
    )
  }

  test("does not observe or mark a message when the widget is closed", async () => {
    await render(false)
    expect(observe).not.toHaveBeenCalled()
    expect(onRead).not.toHaveBeenCalled()
  })

  test("requires observed visibility and a visible document", async () => {
    await render(true)
    await intersect(false)
    expect(onRead).not.toHaveBeenCalled()
    await intersect(true)
    expect(onRead).toHaveBeenCalledTimes(1)
    visibility = "hidden"
    await intersect(true)
    expect(onRead).toHaveBeenCalledTimes(1)
  })

  test("fails closed if visibility tracking is unavailable", async () => {
    vi.stubGlobal("IntersectionObserverEntry", class {})
    await render(true)
    expect(observe).not.toHaveBeenCalled()
    expect(onRead).not.toHaveBeenCalled()
  })
})
