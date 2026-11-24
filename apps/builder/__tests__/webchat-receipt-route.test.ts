// @vitest-environment node
import { NextRequest, NextResponse } from "next/server"
import { beforeEach, describe, expect, test, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  workspace: vi.fn(),
  contactInbox: vi.fn(),
  conversation: vi.fn(),
  webchat: vi.fn(),
  token: vi.fn(),
  capability: vi.fn(),
  rateLimit: vi.fn(),
  receipt: vi.fn(),
}))
vi.mock("@chatbotx.io/business", () => ({
  workspaceService: { find: mocks.workspace },
  contactInboxService: { findLatestBySource: mocks.contactInbox },
  conversationService: { findBy: mocks.conversation },
  isWorkspaceScheduledForDeletion: () => false,
}))
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}))
vi.mock("@/features/integration-webchat/queries", () => ({
  findIntegrationWebchat: mocks.webchat,
}))
vi.mock("@/features/integration-webchat/lib/webchat-access-token", () => ({
  verifyWebchatAccessToken: mocks.token,
}))
vi.mock("@/features/integration-webchat/lib/receipt-capability", () => ({
  verifyReceiptCapability: mocks.capability,
}))
vi.mock("@/features/integration-webchat/lib/record-receipt", () => ({
  recordWebchatReceipt: mocks.receipt,
}))
vi.mock("@/lib/rate-limit/guest-rate-limit", () => ({
  checkGuestRateLimit: mocks.rateLimit,
  getGuestClientIp: () => "test-ip",
}))
vi.mock("@/features/messages/actions/create-webchat-message.action", () => ({
  handleCreateWebchatMessage: vi.fn(),
}))
vi.mock("@/features/messages/queries", () => ({ listMessages: vi.fn() }))
vi.mock("@/lib/errors/server-handler", () => ({
  serverErrorHandler: () => NextResponse.json({ ok: false }, { status: 400 }),
}))

import { PATCH } from "@/app/api/guest/messages/route"

const body = {
  workspaceId: "1",
  webchatId: "2",
  guestConversationId: "1:guest",
  parentOrigin: "https://example.test",
  id: "3",
  attemptId: "attempt-1",
  createdAt: "2026-01-01T00:00:00.000Z",
  status: "read",
}
const request = (data: unknown = body) =>
  new NextRequest("https://builder.test/api/guest/messages", {
    method: "PATCH",
    headers: {
      authorization: "Bearer guest-token",
      "content-type": "application/json",
      "x-webchat-receipt": "capability",
    },
    body: JSON.stringify(data),
  })

describe("guest receipt endpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.workspace.mockResolvedValue({ id: "1" })
    mocks.webchat.mockResolvedValue({ inboxId: "4", authorizedDomains: [] })
    mocks.token.mockResolvedValue({ authorized: true })
    mocks.capability.mockResolvedValue(true)
    mocks.rateLimit.mockResolvedValue({ limited: false, retryAfter: 1 })
    mocks.contactInbox.mockResolvedValue({
      id: "5",
      contactId: "6",
      channel: "webchat",
    })
    mocks.conversation.mockResolvedValue({ id: "7" })
    mocks.receipt.mockResolvedValue("ok")
  })

  test("derives conversation and inbox from the signed guest instead of the request", async () => {
    expect((await PATCH(request())).status).toBe(200)
    expect(mocks.capability).toHaveBeenCalledWith({
      token: "capability",
      guestConversationId: "1:guest",
      workspaceId: "1",
      webchatId: "2",
      scope: "message:read",
    })
    expect(mocks.contactInbox).toHaveBeenCalledWith({
      inboxId: "4",
      sourceId: "1:guest",
      workspaceId: "1",
    })
    expect(mocks.conversation).toHaveBeenCalledWith({
      where: { workspaceId: "1", contactId: "6" },
    })
    expect(mocks.receipt).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "3",
        attemptId: "attempt-1",
        workspaceId: "1",
        inboxId: "4",
        contactInboxId: "5",
        conversationId: "7",
      }),
    )
  })

  test.each([
    "token",
    "capability",
  ])("rejects a missing or invalid %s", async (kind) => {
    if (kind === "token") {
      mocks.token.mockResolvedValue({ authorized: false })
    } else {
      mocks.capability.mockResolvedValue(false)
    }
    expect((await PATCH(request())).status).toBe(403)
    expect(mocks.receipt).not.toHaveBeenCalled()
  })

  test("rejects client-supplied conversation or inbox overrides", async () => {
    expect(
      (await PATCH(request({ ...body, conversationId: "other" }))).status,
    ).toBe(400)
    expect(mocks.receipt).not.toHaveBeenCalled()
  })

  test.each([
    undefined,
    "",
    "  ",
    "attempt other",
    "a".repeat(129),
  ])("rejects missing or malformed observed attempt %s", async (attemptId) => {
    expect((await PATCH(request({ ...body, attemptId }))).status).toBe(400)
    expect(mocks.receipt).not.toHaveBeenCalled()
  })

  test("rate limits before reading the guest conversation", async () => {
    mocks.rateLimit.mockResolvedValue({ limited: true, retryAfter: 3 })
    expect((await PATCH(request())).status).toBe(429)
    expect(mocks.contactInbox).not.toHaveBeenCalled()
  })
})
