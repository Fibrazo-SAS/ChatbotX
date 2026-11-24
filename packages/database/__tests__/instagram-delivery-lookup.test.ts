import { PgDialect } from "drizzle-orm/pg-core"
import { describe, expect, test, vi } from "vitest"

vi.mock("@chatbotx.io/redis", () => ({
  withCache: async (_key: string, fn: () => Promise<unknown>) => await fn(),
  invalidateCacheByTags: vi.fn(),
  distributedLock: {},
}))

const { ShardedMessageRepository } = await import(
  "../src/sharding/message/repository/sharded-message-repository"
)

describe("provider delivery ID lookup", () => {
  test("queries every shard on primary with workspace, conversation, contact inbox, channel and part ID", async () => {
    const query = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
    }
    const client = { select: vi.fn().mockReturnValue(query) }
    const shardManager = {
      getShardsForTimeRange: vi
        .fn()
        .mockResolvedValue([
          { shard: { id: "shard-1" } },
          { shard: { id: "shard-2" } },
        ]),
      getWriteShardInfo: vi
        .fn()
        .mockResolvedValue({ shard: { id: "shard-2" } }),
      getShardClient: vi.fn().mockResolvedValue(client),
    }
    const repo = new ShardedMessageRepository(shardManager as never)
    await expect(
      repo.findByDeliveryProviderId({
        workspaceId: "ws",
        conversationId: "conversation",
        contactInboxId: "ci",
        channel: "instagram",
        providerMessageId: "mid",
      }),
    ).resolves.toEqual([])
    expect(client.select).toHaveBeenCalledTimes(2)
    const statement = new PgDialect().sqlToQuery(query.where.mock.calls[0]?.[0])
    expect(statement.sql).toContain('"workspaceId"')
    expect(statement.sql).toContain('"conversationId"')
    expect(statement.sql).toContain('"contactInboxId"')
    expect(statement.sql).toContain('"messageType"')
    expect(statement.sql).toContain("@>")
    expect(statement.params).toEqual(
      expect.arrayContaining([
        "ws",
        "conversation",
        "ci",
        "outgoing",
        "instagram",
        JSON.stringify([{ providerMessageId: "mid" }]),
      ]),
    )
  })

  test("does not conceal shard read failures", async () => {
    const repo = new ShardedMessageRepository({
      getShardsForTimeRange: vi
        .fn()
        .mockResolvedValue([{ shard: { id: "shard" } }]),
      getWriteShardInfo: vi.fn().mockResolvedValue(null),
      getShardClient: vi.fn().mockRejectedValue(new Error("unavailable")),
    } as never)
    await expect(
      repo.findByDeliveryProviderId({
        workspaceId: "ws",
        conversationId: "conversation",
        contactInboxId: "ci",
        channel: "instagram",
        providerMessageId: "mid",
      }),
    ).rejects.toThrow("unavailable")
  })
})
