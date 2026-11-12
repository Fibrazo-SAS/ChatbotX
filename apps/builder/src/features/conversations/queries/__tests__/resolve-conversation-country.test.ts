import { describe, expect, test } from "vitest"
import { resolveConversationCountryCode } from "../resolve-conversation-country"

describe("resolveConversationCountryCode", () => {
  test("uses a two-letter stored country code", () => {
    expect(resolveConversationCountryCode({ country: "co" })).toBe("CO")
  })

  test("ignores free-text country names instead of guessing", () => {
    expect(
      resolveConversationCountryCode({
        country: "Colombia",
        phoneNumber: null,
      }),
    ).toBeNull()
  })

  test("derives the country from an international phone number", () => {
    expect(
      resolveConversationCountryCode({
        country: null,
        phoneNumber: "+54 9 11 4567 8901",
      }),
    ).toBe("AR")
  })

  test("adds the plus sign when the stored number omits it", () => {
    expect(
      resolveConversationCountryCode({ phoneNumber: "573001234567" }),
    ).toBe("CO")
  })

  test("returns null for channels without a usable phone", () => {
    expect(
      resolveConversationCountryCode({ country: null, phoneNumber: null }),
    ).toBeNull()
    expect(resolveConversationCountryCode(null)).toBeNull()
  })
})
