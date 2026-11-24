// @vitest-environment node
import { afterEach, describe, expect, test, vi } from "vitest"
import { createGuestSessionStore } from "@/features/integration-webchat/providers/store/guest-sesssion-store"
import {
  buildGuestStorageKey,
  buildReceiptStorageKey,
  GUEST_CONVERSATION_ID_KEY,
} from "@/features/integration-webchat/providers/store/lib/guest-session"
import type { WebchatClientConfig } from "@/features/integration-webchat/providers/store/lib/webchat-client-config"

const config = {
  id: "2",
  workspaceId: "1",
  persistentMenus: [],
} as unknown as WebchatClientConfig

const storage = (entries: Record<string, string> = {}) => {
  const data = new Map(Object.entries(entries))
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  }
}

describe("receipt capability storage", () => {
  afterEach(() => vi.unstubAllGlobals())

  test("preserves the new guest and its capability across store recreation", () => {
    vi.stubGlobal("localStorage", storage())
    const first = createGuestSessionStore(config)
    first.getState().initGuestSession("1:server-id", "signed-capability")
    const next = createGuestSessionStore(config)
    next.getState().initGuestSession("1:another-id", "another-capability")
    expect(next.getState().guestConversationId).toBe("1:server-id")
    expect(next.getState().receiptCapability).toBe("signed-capability")
  })

  test("preserves legacy sessions without adopting a newly minted capability", () => {
    vi.stubGlobal(
      "localStorage",
      storage({ [GUEST_CONVERSATION_ID_KEY]: "legacy" }),
    )
    const session = createGuestSessionStore(config)
    session.getState().initGuestSession("1:new-id", "new-capability")
    expect(session.getState().guestConversationId).toBe("legacy")
    expect(session.getState().receiptCapability).toBeNull()
  })

  test("does not attach a stored capability from a different guest", () => {
    vi.stubGlobal(
      "localStorage",
      storage({
        [buildGuestStorageKey("1", "2")]: "1:guest-a",
        [buildReceiptStorageKey("1", "2")]: JSON.stringify({
          guestConversationId: "1:guest-b",
          receiptCapability: "wrong-capability",
        }),
      }),
    )
    const session = createGuestSessionStore(config)
    session.getState().initGuestSession("1:new-id", "new-capability")
    expect(session.getState().guestConversationId).toBe("1:guest-a")
    expect(session.getState().receiptCapability).toBeNull()
  })
})
