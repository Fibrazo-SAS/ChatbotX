import assert from "node:assert/strict"
import { db, resolveRelationsFilter } from "@chatbotx.io/database/client"
import { conversationModel } from "@chatbotx.io/database/schema"
import { PgDialect } from "drizzle-orm/pg-core"
import { describe, expect, test } from "vitest"
import { buildHumanAttentionWaitingWhere } from "../src/conversation/human-attention"

const now = new Date("2026-11-26T12:00:00.000Z")

describe("independent human waiting filter", () => {
  test("General requires an explicit request, no agent/team and active status, never bot state", () => {
    const where = buildHumanAttentionWaitingWhere({
      workspaceId: "workspace",
      assignedInboxTeamId: null,
      now,
    })
    expect(where).toEqual({
      AND: [
        {
          workspaceId: "workspace",
          humanAttentionWaiting: true,
          assignedUserId: { isNull: true },
          assignedInboxTeamId: { isNull: true },
          archivedAt: { isNull: true },
          OR: [
            { postponedUntil: { isNull: true } },
            { postponedUntil: { lte: now } },
          ],
        },
        {},
      ],
    })
    const filter = resolveRelationsFilter({
      client: db,
      table: conversationModel,
      tsName: "conversationModel",
      where,
    })
    assert(filter)
    const query = new PgDialect().sqlToQuery(filter)
    expect(query.params).toContain(true)
    expect(query.sql).toContain('"humanAttentionWaiting" =')
    expect(query.sql).toContain('"assignedUserId" is null')
    expect(query.sql).toContain('"assignedInboxTeamId" is null')
    expect(query.sql).toContain('"archivedAt" is null')
    expect(query.sql).toContain('"postponedUntil" is null')
    expect(query.sql).toContain('"postponedUntil" <=')
    expect(query.sql).not.toContain('"botEnabled"')
  })

  test("a specific team's waiting filter preserves the same active/request predicates", () => {
    const where = buildHumanAttentionWaitingWhere({
      workspaceId: "workspace",
      assignedInboxTeamId: "team",
      now,
    })
    expect(where.AND).toEqual([
      expect.objectContaining({
        humanAttentionWaiting: true,
        assignedUserId: { isNull: true },
        assignedInboxTeamId: "team",
        archivedAt: { isNull: true },
      }),
      {},
    ])
  })

  test("omitting the team includes General and teams without inferring legacy or bot-only demand", () => {
    const where = buildHumanAttentionWaitingWhere({ workspaceId: "workspace" })
    expect(where.AND).toEqual([
      expect.objectContaining({
        humanAttentionWaiting: true,
        OR: [
          { postponedUntil: { isNull: true } },
          { postponedUntil: { lte: expect.any(Date) } },
        ],
      }),
      {},
    ])
    const [waiting] = where.AND as Record<string, unknown>[]
    expect(waiting).not.toHaveProperty("assignedInboxTeamId")
  })

  test("additional permissions and relation filters cannot replace workspace, request or active predicates", () => {
    const extra = {
      workspaceId: "different-workspace",
      humanAttentionWaiting: false,
      archivedAt: { isNotNull: true },
      postponedUntil: { gt: now },
      contact: { blockedAt: { isNull: true } },
      contactInboxes: { channel: "whatsapp" },
    }
    const where = buildHumanAttentionWaitingWhere({
      workspaceId: "workspace",
      assignedInboxTeamId: null,
      where: extra,
      now,
    })
    expect(where.AND).toEqual([
      expect.objectContaining({
        workspaceId: "workspace",
        humanAttentionWaiting: true,
        archivedAt: { isNull: true },
        assignedInboxTeamId: { isNull: true },
      }),
      extra,
    ])
    expect(extra.workspaceId).toBe("different-workspace")
    const filter = resolveRelationsFilter({
      client: db,
      table: conversationModel,
      tsName: "conversationModel",
      where,
    })
    assert(filter)
    const query = new PgDialect().sqlToQuery(filter)
    expect(query.params).toEqual(
      expect.arrayContaining(["workspace", "different-workspace", true, false]),
    )
    expect(query.sql).toContain("exists")
    expect(query.sql).toContain('"blockedAt" is null')
    expect(query.sql).toContain('"archivedAt" is null')
    expect(query.sql).toContain('"archivedAt" is not null')
  })
})
