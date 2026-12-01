// @vitest-environment node

import { beforeEach, describe, expect, test, vi } from "vitest"
import type { ContactFilterCriteria } from "@/features/contact-filter/schema"

vi.mock("@chatbotx.io/business", () => ({
  conversationService: { findManyQuery: vi.fn() },
}))
vi.mock("@chatbotx.io/business/errors", () => ({
  notFoundException: vi.fn(),
}))
vi.mock("@chatbotx.io/database/client", () => ({
  sql: vi.fn(() => "agent-last-read-sql"),
}))
vi.mock("@chatbotx.io/database/queries", () => ({
  applyContactFilter: vi.fn(() => ({})),
  buildSmartKeywordWhere: vi.fn(
    (keyword: string, options?: { includeEmailAndPhone?: boolean }) => ({
      OR: [
        { firstName: { ilike: `%${keyword}%` } },
        { lastName: { ilike: `%${keyword}%` } },
        ...(options?.includeEmailAndPhone === false
          ? []
          : [{ email: { ilike: `%${keyword}%` } }]),
      ],
    }),
  ),
  parseConversationAssigneeValues: vi.fn((values: string[]) => ({
    hasUnassigned: values.includes("unassigned"),
    inboxTeamIds: values
      .filter((value) => value.startsWith("t_"))
      .map((value) => value.slice(2)),
    userIds: values
      .filter((value) => value.startsWith("u_"))
      .map((value) => value.slice(2)),
  })),
  pruneEmailPhoneFilterConditions: (
    contactFilter:
      | { operator: "and" | "or"; conditions: unknown[] }
      | undefined,
    canViewEmailAndPhone: boolean,
  ) =>
    canViewEmailAndPhone || !contactFilter
      ? contactFilter
      : {
          operator: contactFilter.operator,
          conditions: contactFilter.conditions.filter((condition) => {
            const field =
              typeof condition === "object" && condition !== null
                ? (condition as { field?: unknown }).field
                : undefined
            return ![
              "email",
              "phone",
              "hasContactInfo",
              "emailWasVerified",
              "optedInForEmail",
              "existingContact",
            ].includes(String(field))
          }),
        },
  UNASSIGNED_ASSIGNEE_VALUE: "unassigned",
}))
vi.mock("@chatbotx.io/database/repositories", () => ({
  createMessageRepository: vi.fn(),
}))
vi.mock("@/lib/auth/utils", () => ({
  assertCurrentUserCanAccessChatbot: vi.fn(),
}))
vi.mock("@/lib/pagination", () => ({
  decodeCursor: vi.fn(),
  encodeCursor: vi.fn(),
}))

const { buildConversationFilterSummaryWheres, buildConversationWhere } =
  await import("../build-conversation-where")
const { applyContactFilter, buildSmartKeywordWhere } = await import(
  "@chatbotx.io/database/queries"
)

const baseInput = {
  perPage: 20,
  cursor: undefined,
  keyword: "",
  botCategory: "all" as const,
  assignedId: "all",
  tags: [],
}

describe("buildConversationWhere channel filter", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test("does not restrict by contactInboxes when channel is the omnichannel sentinel", () => {
    const where = buildConversationWhere(
      "1",
      { ...baseInput, channel: "omnichannel" },
      null,
    )

    expect(where.contactInboxes).toBeUndefined()
  })

  test("restricts by contactInboxes when a real channel is selected", () => {
    const where = buildConversationWhere(
      "1",
      { ...baseInput, channel: "messenger" },
      null,
    )

    expect(where.contactInboxes).toEqual({ channel: "messenger" })
  })

  test("combines selected channels into one contactInbox criterion", () => {
    const where = buildConversationWhere(
      "1",
      { ...baseInput, channels: ["whatsapp", "telegram"] },
      null,
    )

    expect(where.AND).toContainEqual({
      contactInboxes: { channel: { in: ["whatsapp", "telegram"] } },
    })
  })

  test("derives the mine criterion from the server-provided user id", () => {
    const where = buildConversationWhere(
      "1",
      { ...baseInput, mineOnly: true },
      null,
      { currentUserId: "42" },
    )

    expect(where.AND).toContainEqual({ assignedUserId: "42" })
  })

  test("fails closed for mine when no authenticated user id is available", () => {
    const where = buildConversationWhere(
      "1",
      { ...baseInput, mineOnly: true },
      null,
    )

    expect(where.AND).toContainEqual({ id: { in: [] } })
  })

  test("combines mine and unassigned filters instead of replacing either", () => {
    const where = buildConversationWhere(
      "1",
      { ...baseInput, mineOnly: true, unassignedOnly: true },
      null,
      { currentUserId: "42" },
    )

    expect(where.AND).toEqual(
      expect.arrayContaining([
        { assignedUserId: "42" },
        {
          assignedUserId: { isNull: true },
          assignedInboxTeamId: { isNull: true },
        },
      ]),
    )
  })

  test("hides future postponed conversations while keeping due ones visible", () => {
    const now = new Date("2026-11-25T12:00:00.000Z")
    const where = buildConversationWhere("1", baseInput, null, { now })

    expect(where.AND).toContainEqual({
      OR: [
        { postponedUntil: { isNull: true } },
        { postponedUntil: { lte: now } },
      ],
    })
  })

  test("shows only the current advisor's future postpones in the postponed view", () => {
    const now = new Date("2026-11-25T12:00:00.000Z")
    const where = buildConversationWhere(
      "1",
      { ...baseInput, postponedOnly: true },
      null,
      { currentUserId: "42", now },
    )

    expect(where.AND).toContainEqual({ postponedUntil: { gt: now } })
    expect(where.AND).toContainEqual({ assignedUserId: "42" })
  })

  test("fails closed in the postponed view without a current user", () => {
    const where = buildConversationWhere(
      "1",
      { ...baseInput, postponedOnly: true },
      null,
      { now: new Date("2026-11-25T12:00:00.000Z") },
    )

    expect(where.AND).toContainEqual({ id: { in: [] } })
  })

  test("includes unassigned postponements only when explicitly allowed", () => {
    const now = new Date("2026-11-25T12:00:00.000Z")
    const where = buildConversationWhere(
      "1",
      { ...baseInput, postponedOnly: true },
      null,
      { currentUserId: "42", includeUnassignedPostponed: true, now },
    )
    expect(where.AND).toContainEqual({
      OR: [
        { assignedUserId: "42" },
        {
          assignedUserId: { isNull: true },
          assignedInboxTeamId: { isNull: true },
        },
      ],
    })
    expect(where.AND).toContainEqual({ postponedUntil: { gt: now } })
  })

  test("combines an agent with a separate inbox team queue", () => {
    const where = buildConversationWhere(
      "1",
      { ...baseInput, assigneeId: "u_42", queueId: "99" },
      null,
    )

    expect(where.AND).toEqual(
      expect.arrayContaining([
        { assignedUserId: "42" },
        { assignedInboxTeamId: "99" },
      ]),
    )
  })

  test("counts all conversations separately from the selected queue", () => {
    const summary = buildConversationFilterSummaryWheres("1", {
      ...baseInput,
      queueId: "99",
    })

    expect(summary.baseWhere.AND).toEqual(
      expect.arrayContaining([
        {
          OR: [
            { postponedUntil: { isNull: true } },
            { postponedUntil: { lte: expect.any(Date) } },
          ],
        },
      ]),
    )
    expect(summary.filteredWhere.AND).toContainEqual({
      assignedInboxTeamId: "99",
    })
  })

  test("filters by a WhatsApp line without replacing the channel criterion", () => {
    const where = buildConversationWhere(
      "1",
      { ...baseInput, channel: "whatsapp", whatsappInboxId: "10" },
      null,
    )

    expect(where.contactInboxes).toEqual({ channel: "whatsapp" })
    expect(where.AND).toContainEqual({
      contactInboxes: { channel: "whatsapp", inboxId: "10" },
    })
  })

  test("counts every WhatsApp line in the base summary while filtering the result set", () => {
    const summary = buildConversationFilterSummaryWheres("1", {
      ...baseInput,
      whatsappInboxId: "10",
    })

    expect(summary.baseWhere.AND).toEqual(
      expect.arrayContaining([
        {
          OR: [
            { postponedUntil: { isNull: true } },
            { postponedUntil: { lte: expect.any(Date) } },
          ],
        },
      ]),
    )
    expect(summary.filteredWhere.AND).toContainEqual({
      contactInboxes: { channel: "whatsapp", inboxId: "10" },
    })
  })

  test("includes never-read conversations with activity without overriding cursor conditions", () => {
    const cursorDate = new Date("2026-11-12T12:00:00Z")
    const where = buildConversationWhere(
      "1",
      { ...baseInput, unreadOnly: true },
      { id: "42", lastActivityAt: cursorDate },
    )

    expect(where.OR).toBeDefined()
    expect(where.AND).toContainEqual({
      OR: [
        {
          agentLastReadAt: { isNull: true },
          lastActivityAt: { isNotNull: true },
        },
        { lastActivityAt: { gt: "agent-last-read-sql" } },
      ],
    })
  })

  test("limits Sysbrazo ticket filters to verified, active conversation contexts", () => {
    const now = new Date("2026-11-12T12:00:00Z")
    const where = buildConversationWhere(
      "1",
      {
        ...baseInput,
        hasOpenSysbrazoTicket: true,
        hasMassiveSysbrazoIncident: true,
      },
      null,
      { now },
    )

    expect(where.AND).toEqual(
      expect.arrayContaining([
        {
          sysbrazoClientContext: {
            expiresAt: { gt: now },
            hasOpenTicket: true,
            ticketStatusVerified: true,
          },
        },
        {
          sysbrazoClientContext: {
            expiresAt: { gt: now },
            hasMassiveIncident: true,
            ticketStatusVerified: true,
          },
        },
      ]),
    )
  })

  test("filters a custom creation-date range inclusively", () => {
    const where = buildConversationWhere(
      "1",
      {
        ...baseInput,
        createdAtRange: {
          preset: "custom",
          from: new Date(2026, 10, 1, 15),
          to: new Date(2026, 10, 3, 15),
        },
      },
      null,
    )

    expect(where.createdAt).toEqual({
      gte: new Date(2026, 10, 1),
      lte: new Date(2026, 10, 3, 23, 59, 59, 999),
    })
  })

  test("composes keyword and contact filter OR branches without overwriting either", () => {
    vi.mocked(applyContactFilter).mockReturnValueOnce({
      OR: [{ email: { ilike: "%ada%" } }],
    })

    const where = buildConversationWhere(
      "1",
      {
        ...baseInput,
        keyword: "ada",
        contactFilter: { operator: "or", conditions: [] },
      },
      null,
    )

    expect(where.contact).toEqual({
      AND: [
        { blockedAt: { isNull: true } },
        {
          OR: [
            { firstName: { ilike: "%ada%" } },
            { lastName: { ilike: "%ada%" } },
            { email: { ilike: "%ada%" } },
          ],
        },
        { OR: [{ email: { ilike: "%ada%" } }] },
      ],
    })
  })

  test("forwards a restricted email/phone scope to the smart keyword search", () => {
    buildConversationWhere("1", { ...baseInput, keyword: "ada@x.com" }, null, {
      includeEmailAndPhone: false,
    })

    expect(vi.mocked(buildSmartKeywordWhere)).toHaveBeenCalledWith(
      "ada@x.com",
      {
        includeEmailAndPhone: false,
      },
    )
  })

  test("prunes email/phone contact-filter conditions when emailAndPhone is denied", () => {
    const contactFilter = {
      operator: "and" as const,
      conditions: [
        { field: "email", operator: "eq", value: "ada@example.com" },
        { field: "hasContactInfo", operator: "in", value: ["phone"] },
        { field: "fullName", operator: "contains", value: "Ada" },
      ],
    } satisfies ContactFilterCriteria

    buildConversationWhere("1", { ...baseInput, contactFilter }, null, {
      includeEmailAndPhone: false,
    })

    expect(vi.mocked(applyContactFilter)).toHaveBeenCalledWith(
      {
        operator: "and",
        conditions: [{ field: "fullName", operator: "contains", value: "Ada" }],
      },
      "1",
    )
  })

  test("defaults to including email/phone when no scope is provided", () => {
    buildConversationWhere("1", { ...baseInput, keyword: "ada" }, null)

    expect(vi.mocked(buildSmartKeywordWhere)).toHaveBeenCalledWith("ada", {
      includeEmailAndPhone: true,
    })
  })
})
