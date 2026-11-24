import { describe, expect, test } from "vitest"
import { parseSdkError } from "../src/lib/util"

describe("parseSdkError", () => {
  test("preserves an ordinary error message without inventing a provider code", async () => {
    const result = await parseSdkError(new Error("socket timed out"))

    expect(result.message).toBe("socket timed out")
    expect(result.source).toBe("local")
    expect(result.code).toBe(-1)
  })

  test("provides a fallback for non-error values", async () => {
    const result = await parseSdkError({ token: "not surfaced" })

    expect(result.message).toBe("Unknown error.")
    expect(result.source).toBe("local")
    expect(JSON.stringify(result)).not.toContain("token")
  })
})
