import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import type { AttentionQueuesProps } from "../src/features/chat-settings/attention-queues"
import { AttentionQueuesSettings } from "../src/features/chat-settings/attention-queues-settings"

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock("@/features/attention-queues/actions", () => ({
  createAttentionQueueAction: mocks.create,
  updateAttentionQueueAction: mocks.update,
  deleteAttentionQueueAction: mocks.delete,
}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}))
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}))
let controls: AttentionQueuesProps
vi.mock("@/features/chat-settings/attention-queues", () => ({
  AttentionQueues: (props: AttentionQueuesProps) => {
    controls = props
    return null
  },
}))

const settings = {
  name: "Support",
  useDefaults: true,
  slots: null,
  averageSessionMinutes: null,
  sessionTimeoutMinutes: null,
  userTimeoutSeconds: null,
  agentTimeoutSeconds: null,
  skillLevel: null,
  tagId: "30",
  transferMode: "specific" as const,
  destinationIds: ["20"],
}
const queues = [{ id: "10", queueId: "support", ...settings }]
const tags = [{ id: "30", name: "Support tag" }]
let root: Root
let container: HTMLDivElement

beforeEach(() => {
  vi.clearAllMocks()
  mocks.create.mockResolvedValue({ data: { id: "10" } })
  mocks.update.mockResolvedValue({ data: { id: "10" } })
  mocks.delete.mockResolvedValue({ data: { id: "10" } })
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  act(() =>
    root.render(
      <AttentionQueuesSettings queues={queues} tags={tags} workspaceId="1" />,
    ),
  )
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

test("keeps the existing queue UI and passes its real server-loaded data unchanged", () => {
  expect(controls.queues).toBe(queues)
  expect(controls.tags).toBe(tags)
  expect(mocks.create).not.toHaveBeenCalled()
})

test("binds all mutations to the displayed workspace and refreshes after acknowledgement", async () => {
  await expect(
    controls.onCreate({ queueId: "support", settings }),
  ).resolves.toEqual({ ok: true })
  await expect(controls.onUpdate("10", settings)).resolves.toEqual({ ok: true })
  await expect(controls.onDelete("10")).resolves.toEqual({ ok: true })
  expect(mocks.create).toHaveBeenCalledWith("1", {
    queueId: "support",
    settings,
  })
  expect(mocks.update).toHaveBeenCalledWith("1", { id: "10", settings })
  expect(mocks.delete).toHaveBeenCalledWith("1", { id: "10" })
  expect(mocks.refresh).toHaveBeenCalledTimes(3)
})

test.each([
  { serverError: "Permission denied", expected: "Permission denied" },
  { expected: "operationError" },
  { expected: "operationError" },
])("does not report success or refresh for a rejected or missing response: %j", async (response) => {
  mocks.create.mockResolvedValueOnce(response)
  await expect(
    controls.onCreate({ queueId: "support", settings }),
  ).resolves.toEqual({ ok: false, message: response.expected })
  expect(mocks.refresh).not.toHaveBeenCalled()
})

test("returns translated validation and transport failures without clearing the form", async () => {
  mocks.update.mockResolvedValueOnce({
    validationErrors: { settings: ["Invalid"] },
  })
  await expect(controls.onUpdate("10", settings)).resolves.toEqual({
    ok: false,
    message: "invalid",
  })
  mocks.delete.mockRejectedValueOnce(new Error("Network unavailable"))
  await expect(controls.onDelete("10")).resolves.toEqual({
    ok: false,
    message: "operationError",
  })
  expect(mocks.refresh).not.toHaveBeenCalled()
})

test("waits for persistence to be acknowledged before resolving success", async () => {
  const deferred = Promise.withResolvers<{ data: { id: string } }>()
  mocks.create.mockReturnValueOnce(deferred.promise)
  const pending = controls.onCreate({ queueId: "support", settings })
  expect(mocks.refresh).not.toHaveBeenCalled()
  deferred.resolve({ data: { id: "10" } })
  await expect(pending).resolves.toEqual({ ok: true })
  expect(mocks.refresh).toHaveBeenCalledOnce()
})

test("uses new workspace props rather than retaining a previous workspace binding", async () => {
  act(() =>
    root.render(
      <AttentionQueuesSettings queues={[]} tags={[]} workspaceId="2" />,
    ),
  )
  await controls.onDelete("20")
  expect(mocks.delete).toHaveBeenCalledExactlyOnceWith("2", { id: "20" })
  expect(controls.queues).toEqual([])
  expect(controls.tags).toEqual([])
})
