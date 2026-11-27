import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, expect, test, vi } from "vitest"
import { type AttentionQueue, AttentionQueues } from "../attention-queues"

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
}))
vi.mock("@chatbotx.io/ui/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div>{children}</div> : null,
  DialogContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DialogDescription: ({ children }: { children: ReactNode }) => (
    <p>{children}</p>
  ),
  DialogFooter: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DialogHeader: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
}))

const queue: AttentionQueue = {
  id: "internal-1",
  queueId: "support",
  name: "Support",
  useDefaults: false,
  slots: 2,
  averageSessionMinutes: 8,
  sessionTimeoutMinutes: 15,
  userTimeoutSeconds: 10,
  agentTimeoutSeconds: 20,
  skillLevel: 1,
  tagId: null,
  transferMode: "specific",
  destinationIds: ["internal-2"],
}
const other: AttentionQueue = {
  ...queue,
  id: "internal-2",
  queueId: "sales",
  name: "Sales",
  transferMode: "none",
  destinationIds: [],
}
let root: Root | undefined
let container: HTMLDivElement
const onCreate = vi.fn()
const onUpdate = vi.fn()
const onDelete = vi.fn()

function render() {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  act(() =>
    root?.render(
      <AttentionQueues
        onCreate={onCreate}
        onDelete={onDelete}
        onUpdate={onUpdate}
        pageSize={1}
        queues={[queue, other]}
        tags={[]}
      />,
    ),
  )
}

function button(text: string) {
  const found = Array.from(container.querySelectorAll("button")).find(
    (item) => item.textContent === text,
  )
  if (!found) {
    throw new Error(`Missing button: ${text}`)
  }
  return found
}

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  vi.resetAllMocks()
})

test("paginates real queue rows and presents disabled import", () => {
  render()
  expect(container.textContent).toContain("support")
  expect(container.textContent).not.toContain("sales")
  expect(button("import").disabled).toBe(true)
  act(() => button("next").click())
  expect(container.textContent).toContain("sales")
  expect(container.textContent).not.toContain("support")
})

test("editing preserves the ID and sends null parameters when defaults are selected", async () => {
  onUpdate.mockResolvedValue({ ok: true })
  render()
  act(() => button("edit").click())
  const form = container.querySelector("form")
  expect(form).not.toBeNull()
  const id = Array.from(container.querySelectorAll("input")).find(
    (input) => input.value === "support",
  )
  expect(id?.disabled).toBe(true)
  const defaults = container.querySelector<HTMLInputElement>(
    "input[type=checkbox]",
  )
  act(() => defaults?.click())
  expect(
    Array.from(container.querySelectorAll("input[type=number]")).every(
      (input) => (input as HTMLInputElement).disabled,
    ),
  ).toBe(true)
  await act(async () =>
    form?.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    ),
  )
  expect(onUpdate).toHaveBeenCalledWith(
    "internal-1",
    expect.objectContaining({
      useDefaults: true,
      slots: null,
      averageSessionMinutes: null,
      sessionTimeoutMinutes: null,
      userTimeoutSeconds: null,
      agentTimeoutSeconds: null,
      skillLevel: null,
      transferMode: "specific",
      destinationIds: ["internal-2"],
    }),
  )
})

test("a rejected delete keeps its dialog open and reports the error", async () => {
  onDelete.mockResolvedValue({ ok: false, message: "Denied" })
  render()
  act(() => button("delete").click())
  const deleteButtons = Array.from(container.querySelectorAll("button")).filter(
    (item) => item.textContent === "delete",
  )
  await act(async () => deleteButtons.at(-1)?.click())
  expect(onDelete).toHaveBeenCalledWith("internal-1")
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("Denied")
  expect(container.textContent).toContain("deleteTitle")
})

test("changing transfer mode to none does not send previously selected destinations", async () => {
  onUpdate.mockResolvedValue({ ok: true })
  render()
  act(() => button("edit").click())
  const radios = Array.from(
    container.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
  )
  expect(radios.find((radio) => radio.value === "specific")?.checked).toBe(true)
  act(() => radios.find((radio) => radio.value === "none")?.click())
  expect(container.textContent).not.toContain("allowedHelp")
  await act(async () =>
    container
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  )
  expect(onUpdate).toHaveBeenCalledWith(
    "internal-1",
    expect.objectContaining({ transferMode: "none", destinationIds: [] }),
  )
})

test("search filters real queue names and resets pagination", () => {
  render()
  act(() => button("next").click())
  const search = container.querySelector<HTMLInputElement>(
    'input[type="search"]',
  )
  expect(search).not.toBeNull()
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(search, "support")
    search?.dispatchEvent(new Event("input", { bubbles: true }))
  })
  expect(container.textContent).toContain("support")
  expect(container.textContent).not.toContain("sales")
  expect(button("previous").disabled).toBe(true)
  expect(button("next").disabled).toBe(true)
})

test("cancelling create or delete does not invoke a mutation", () => {
  render()
  act(() => button("new").click())
  expect(container.textContent).toContain("runtimeUnavailable")
  act(() => button("cancel").click())
  expect(container.querySelector("form")).toBeNull()
  act(() => button("delete").click())
  act(() => button("cancel").click())
  expect(container.textContent).not.toContain("deleteTitle")
  expect(onCreate).not.toHaveBeenCalled()
  expect(onDelete).not.toHaveBeenCalled()
})

test("rejected edits retain the draft and show the server result", async () => {
  onUpdate.mockResolvedValue({ ok: false, message: "Denied" })
  render()
  act(() => button("edit").click())
  await act(async () =>
    container
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  )
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("Denied")
  expect(container.querySelector("form")).not.toBeNull()
  expect(
    Array.from(container.querySelectorAll("input")).find(
      (input) => input.value === "support",
    )?.disabled,
  ).toBe(true)
})

test("keeps the edit dialog pending and prevents duplicate submissions", async () => {
  const deferred = Promise.withResolvers<{ ok: true }>()
  onUpdate.mockReturnValue(deferred.promise)
  render()
  act(() => button("edit").click())
  const form = container.querySelector("form")
  await act(async () =>
    form?.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    ),
  )
  expect(button("save").disabled).toBe(true)
  expect(button("cancel").disabled).toBe(true)
  await act(async () =>
    form?.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    ),
  )
  expect(onUpdate).toHaveBeenCalledOnce()
  await act(async () => deferred.resolve({ ok: true }))
  expect(container.querySelector("form")).toBeNull()
})
