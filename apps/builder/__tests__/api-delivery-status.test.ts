// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(),
  workspace: vi.fn(),
  inbox: vi.fn(),
  enqueue: vi.fn(),
}))

vi.mock("@chatbotx.io/business", () => ({
  workspaceService: { findById: mocks.workspace },
  inboxService: { find: mocks.inbox },
  isWorkspaceScheduledForDeletion: () => false,
}))
vi.mock("@chatbotx.io/business/errors", () => ({
  ChatbotXException: class ChatbotXException extends Error {},
}))
vi.mock("@chatbotx.io/integration-api", async () => {
  const { z } = await import("zod")
  return {
    incomingApiMessageSchema: z.object({
      message: z.object({ sourceId: z.string() }),
    }),
  }
})
vi.mock("@chatbotx.io/worker-config", () => ({
  enqueueIntegrationJob: mocks.enqueue,
}))
vi.mock("@/features/integration-api/lib/token-hash", () => ({
  hashToken: (token: string) => Promise.resolve(`hash:${token}`),
}))
vi.mock("@/features/integration-api/queries/find-by-token-hash", () => ({
  findIntegrationApiByTokenHash: mocks.lookup,
}))
vi.mock("@/lib/rate-limit/channel-api-rate-limit", () => ({
  checkChannelApiRateLimit: () => Promise.resolve({ limited: false }),
}))
vi.mock("@/lib/log", () => ({ logger: { debug: vi.fn() } }))
vi.mock("@/orpc", async () => {
  const { base } = await import("@/middlewares/context")
  const { channelApiTokenAuthMidddleware } = await import(
    "@/middlewares/channel-api-token-auth"
  )
  return { channelApiTokenAPI: base.use(channelApiTokenAuthMidddleware) }
})

import { call } from "@orpc/server"
import { channelApiAPIs } from "@/features/integration-api/api"

const input = {
  messageId: "external",
  status: "delivered" as const,
  timestamp: "2026-01-01T00:00:00Z",
  callbackData: "cx1:123:1767225600000:attempt:part-1",
}
const context = { headers: new Headers({ authorization: "Bearer token" }) }

describe("API delivery status authentication", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.lookup.mockResolvedValue({
      enabled: true,
      workspaceId: "20",
      inboxId: "10",
    })
    mocks.workspace.mockResolvedValue({ id: "20" })
    mocks.inbox.mockResolvedValue({
      id: "10",
      workspaceId: "20",
      channel: "api",
    })
  })

  test("uses the authenticated inbox and configures bounded retries", async () => {
    await call(channelApiAPIs.channelApiDeliveryStatus, input, { context })
    expect(mocks.lookup).toHaveBeenCalledWith({ tokenHash: "hash:token" })
    expect(mocks.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          integrationIdentifier: "10",
          payload: input,
        }),
      }),
      { attempts: 12, backoff: { type: "fixed", delay: 5000 } },
    )
  })

  test("rejects missing or disabled bearer tokens", async () => {
    await expect(
      call(channelApiAPIs.channelApiDeliveryStatus, input, {
        context: { headers: new Headers() },
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" })
    mocks.lookup.mockResolvedValue({ enabled: false })
    await expect(
      call(channelApiAPIs.channelApiDeliveryStatus, input, { context }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" })
    expect(mocks.enqueue).not.toHaveBeenCalled()
  })

  test("rejects an inbox from another workspace", async () => {
    mocks.inbox.mockResolvedValue({
      id: "10",
      workspaceId: "other",
      channel: "api",
    })
    await expect(
      call(channelApiAPIs.channelApiDeliveryStatus, input, { context }),
    ).rejects.toThrow("Invalid API inbox")
    expect(mocks.enqueue).not.toHaveBeenCalled()
  })

  test("acknowledges legacy receipts without enqueueing an ambiguous update", async () => {
    const { callbackData: _, ...legacy } = input
    await call(channelApiAPIs.channelApiDeliveryStatus, legacy, { context })
    expect(mocks.enqueue).not.toHaveBeenCalled()
  })
})
