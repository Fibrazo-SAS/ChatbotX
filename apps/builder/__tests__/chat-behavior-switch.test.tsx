import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { ChatBehaviorSwitch } from "../src/features/chat-settings/chat-behavior-switch"

const mocks = vi.hoisted(() => ({ save: vi.fn() }))
vi.mock("@/features/chat-settings/actions/settings", () => ({
  saveChatSettingFieldAction: mocks.save,
}))
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}))

let root: Root
let container: HTMLDivElement

function toggle() {
  container.querySelector<HTMLButtonElement>('[role="switch"]')?.click()
}

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  mocks.save.mockResolvedValue({
    data: {
      assignReplyToAgent: true,
      prioritizeFewerQueues: false,
      readOnlyOnReply: false,
    },
  })
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

test("saves only the toggled field for the current workspace", async () => {
  act(() => {
    root.render(
      <ChatBehaviorSwitch
        field="assignReplyToAgent"
        initialEnabled={false}
        workspaceId="1"
      />,
    )
  })
  await act(async () => {
    toggle()
    await Promise.resolve()
  })

  expect(mocks.save).toHaveBeenCalledOnce()
  expect(mocks.save.mock.calls[0]).toEqual([
    "1",
    { field: "assignReplyToAgent", enabled: true },
  ])
  expect(
    container.querySelector('[role="switch"]')?.getAttribute("aria-checked"),
  ).toBe("true")
})

test("rolls back and announces failure when the server rejects the change", async () => {
  mocks.save.mockResolvedValue({ serverError: "Forbidden" })
  act(() => {
    root.render(
      <ChatBehaviorSwitch
        field="assignReplyToAgent"
        initialEnabled={false}
        workspaceId="1"
      />,
    )
  })
  await act(async () => {
    toggle()
    await Promise.resolve()
  })

  expect(
    container.querySelector('[role="switch"]')?.getAttribute("aria-checked"),
  ).toBe("false")
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    "saveFailed",
  )
})
