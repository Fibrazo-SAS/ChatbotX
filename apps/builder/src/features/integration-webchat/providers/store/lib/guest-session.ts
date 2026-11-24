export const GUEST_CONVERSATION_ID_KEY = "x-conversation-id" as const
export const LEGACY_GLOBAL_KEY = GUEST_CONVERSATION_ID_KEY

const memoryStorage = new Map<string, string>()

export const buildGuestStorageKey = (workspaceId: string, webchatId: string) =>
  `${GUEST_CONVERSATION_ID_KEY}:${workspaceId}:${webchatId}`

export const buildReceiptStorageKey = (
  workspaceId: string,
  webchatId: string,
) => `webchat-receipt:${workspaceId}:${webchatId}`

export const readReceiptCapability = (
  workspaceId: string,
  webchatId: string,
  guestConversationId: string,
) => {
  try {
    const raw = safeStorageGet(buildReceiptStorageKey(workspaceId, webchatId))
    if (!raw) {
      return null
    }
    const stored: unknown = JSON.parse(raw)
    if (!stored || typeof stored !== "object") {
      return null
    }
    const value = stored as Record<string, unknown>
    return value.guestConversationId === guestConversationId &&
      typeof value.receiptCapability === "string"
      ? value.receiptCapability
      : null
  } catch {
    return null
  }
}

export const safeStorageGet = (key: string) => {
  try {
    return (
      globalThis.localStorage?.getItem(key) ?? memoryStorage.get(key) ?? null
    )
  } catch {
    return memoryStorage.get(key) ?? null
  }
}

export const safeStorageSet = (key: string, value: string) => {
  try {
    globalThis.localStorage?.setItem(key, value)
  } catch {
    memoryStorage.set(key, value)
  }
}

export const readLegacyGuestId = () => safeStorageGet(LEGACY_GLOBAL_KEY)
