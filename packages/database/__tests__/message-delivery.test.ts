import { describe, expect, test, vi } from "vitest"
import { messageDeliveryErrorSchema } from "../src/partials/message-delivery"
import { ShardedMessageRepository } from "../src/sharding/message/repository/sharded-message-repository"

describe("messageDeliveryErrorSchema", () => {
  test("accepts unknown provider codes and preserves provider text", () => {
    const result = messageDeliveryErrorSchema.parse({
      source: "provider",
      provider: "whatsapp",
      code: 987_654_321,
      message: "A provider error not yet in the catalog",
      details: { traceId: "opaque-trace" },
    })

    expect(result.code).toBe(987_654_321)
    expect(result.message).toBe("A provider error not yet in the catalog")
    expect(result.details).toEqual({ traceId: "opaque-trace" })
  })

  test("preserves a provider code of zero", () => {
    const result = messageDeliveryErrorSchema.parse({
      source: "provider",
      provider: "whatsapp",
      code: 0,
      message: "Provider returned code zero",
    })

    expect(result.code).toBe(0)
  })

  test("does not require a fabricated provider code for local failures", () => {
    const result = messageDeliveryErrorSchema.parse({
      source: "transport",
      provider: "whatsapp",
      message: "Connection timed out",
    })

    expect(result).not.toHaveProperty("code")
  })
})

describe("ShardedMessageRepository.updateMessageDelivery", () => {
  const createdAt = new Date("2026-01-01T00:00:00.000Z")
  const delivery = {
    version: 1 as const,
    channel: "whatsapp",
    attemptId: "attempt-1",
    revision: 1,
    status: "failed" as const,
    parts: [],
    updatedAt: "2026-01-01T00:00:01.000Z",
    error: {
      source: "provider" as const,
      provider: "whatsapp",
      code: 987_654_321,
      message: "Provider rejected the message",
    },
  }

  const makeRepository = (updatedRows: { id: string }[] = []) => {
    const chain = {
      set: vi.fn(),
      where: vi.fn(),
      returning: vi.fn().mockResolvedValue(updatedRows),
    }
    chain.set.mockReturnValue(chain)
    chain.where.mockReturnValue(chain)
    const shardClient = { update: vi.fn().mockReturnValue(chain) }
    const shardManager = {
      getShardsForTimeRange: vi.fn().mockResolvedValue([]),
      getWriteShardInfo: vi.fn().mockResolvedValue({
        shard: { id: "shard-1" },
      }),
      getShardClient: vi.fn().mockResolvedValue(shardClient),
    }
    const repository = new ShardedMessageRepository(shardManager as never)

    return { chain, repository, shardClient }
  }

  test("atomically replaces only the delivery subtree and mirrors its error", async () => {
    const { chain, repository, shardClient } = makeRepository([{ id: "msg-1" }])

    await expect(
      repository.updateMessageDelivery({
        contactInboxId: "ci-1",
        conversationId: "conv-1",
        createdAt,
        delivery,
        expected: null,
        id: "msg-1",
        workspaceId: "ws-1",
      }),
    ).resolves.toEqual({ id: "msg-1" })

    expect(shardClient.update).toHaveBeenCalledOnce()
    expect(chain.set).toHaveBeenCalledWith(
      expect.objectContaining({ sendError: "Provider rejected the message" }),
    )
    expect(chain.where).toHaveBeenCalledOnce()
  })

  test("returns null when the expected delivery version no longer matches", async () => {
    const { repository, shardClient } = makeRepository()

    await expect(
      repository.updateMessageDelivery({
        contactInboxId: "ci-1",
        conversationId: "conv-1",
        createdAt,
        delivery,
        expected: { attemptId: "previous-attempt", revision: 4 },
        id: "msg-1",
        workspaceId: "ws-1",
      }),
    ).resolves.toBeNull()

    expect(shardClient.update).toHaveBeenCalledOnce()
  })
})
