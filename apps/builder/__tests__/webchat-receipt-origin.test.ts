// @vitest-environment node
import { describe, expect, test } from "vitest"
import { sameReceiptOrigin } from "@/features/integration-webchat/lib/use-receipts"

describe("receipt widget origin checks", () => {
  test("compares normalized scheme, host and port", () => {
    expect(
      sameReceiptOrigin(
        "https://example.test:443",
        "https://example.test/path",
      ),
    ).toBe(true)
    expect(
      sameReceiptOrigin("http://example.test", "https://example.test"),
    ).toBe(false)
    expect(
      sameReceiptOrigin(
        "https://example.test.attacker.test",
        "https://example.test",
      ),
    ).toBe(false)
    expect(
      sameReceiptOrigin("https://example.test:444", "https://example.test"),
    ).toBe(false)
  })

  test("rejects opaque or invalid origins", () => {
    expect(sameReceiptOrigin("null", "null")).toBe(false)
    expect(sameReceiptOrigin("garbage", "https://example.test")).toBe(false)
    expect(
      sameReceiptOrigin("data:text/plain,hello", "data:text/plain,hello"),
    ).toBe(false)
  })
})
