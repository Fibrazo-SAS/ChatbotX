import { describe, expect, test } from "vitest"
import type { ListConversationItemResource } from "@/features/conversations/schema/resource"
import {
  selectActiveConversation,
  selectConversationById,
} from "../chat-store-selectors"

const item = (id: string) => ({ id }) as ListConversationItemResource

describe("active detail selectors", () => {
  test("prefers the loaded row over an older snapshot", () => {
    const loaded = item("one")
    expect(
      selectActiveConversation({
        conversations: [loaded],
        activeConversationId: "one",
        activeConversationDetail: item("one"),
      }),
    ).toBe(loaded)
  })

  test("uses the retained detail only for the requested conversation", () => {
    const detail = item("one")
    const state = {
      conversations: [],
      activeConversationId: "one",
      activeConversationDetail: detail,
    }
    expect(selectActiveConversation(state)).toBe(detail)
    expect(selectConversationById(state, "two")).toBeNull()
    expect(selectConversationById(state, null)).toBeNull()
  })

  test("supports existing callers before a detail snapshot is present", () => {
    expect(
      selectActiveConversation({
        conversations: [],
        activeConversationId: null,
      }),
    ).toBeNull()
  })
})
