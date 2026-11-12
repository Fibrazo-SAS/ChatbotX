import { describe, expect, test } from "vitest"
import {
  CUSTOM_FIELD_JSON_MAX_BYTES,
  describeJsonLiteralProblem,
  normalizeGlobalVariableName,
  normalizeJsonLiteral,
  parseJsonLiteral,
} from "../src/custom-field"

describe("parseJsonLiteral", () => {
  test("accepts valid JSON and stores a canonical serialization", () => {
    const result = parseJsonLiteral('{ "b": 2,  "a": [1, true, null] }')

    expect(result).toEqual({
      ok: true,
      serialized: '{"b":2,"a":[1,true,null]}',
    })
  })

  test("reports the engine's syntax detail so the author can fix the input", () => {
    const result = parseJsonLiteral('{"saludo": }')

    expect(result.ok).toBe(false)
    if (result.ok) {
      return
    }
    expect(result.problem.code).toBe("invalidSyntax")
    if (result.problem.code === "invalidSyntax") {
      expect(result.problem.detail.length).toBeGreaterThan(0)
    }
  })

  test("rejects a payload above the byte ceiling and reports both numbers", () => {
    const tooLarge = `"${"x".repeat(CUSTOM_FIELD_JSON_MAX_BYTES)}"`
    const result = parseJsonLiteral(tooLarge)

    expect(result.ok).toBe(false)
    if (result.ok || result.problem.code !== "tooLarge") {
      throw new Error("expected a tooLarge problem")
    }
    expect(result.problem.limitBytes).toBe(CUSTOM_FIELD_JSON_MAX_BYTES)
    expect(result.problem.actualBytes).toBeGreaterThan(
      CUSTOM_FIELD_JSON_MAX_BYTES,
    )
  })

  test("measures the limit in UTF-8 bytes, not characters", () => {
    // Each "á" is two bytes, so this fits by character count but not by bytes.
    const multiByte = `"${"á".repeat(CUSTOM_FIELD_JSON_MAX_BYTES / 2 + 1)}"`
    const result = parseJsonLiteral(multiByte)

    expect(result.ok).toBe(false)
  })
})

describe("normalizeJsonLiteral", () => {
  test("returns null for blank and invalid input", () => {
    expect(normalizeJsonLiteral("")).toBeNull()
    expect(normalizeJsonLiteral("{")).toBeNull()
  })

  test("returns the canonical serialization for valid input", () => {
    expect(normalizeJsonLiteral("  [ 1, 2 ]  ")).toBe("[1,2]")
  })
})

describe("describeJsonLiteralProblem", () => {
  test("explains the size failure with the limit", () => {
    expect(
      describeJsonLiteralProblem({
        code: "tooLarge",
        actualBytes: 70_000,
        limitBytes: 65_536,
      }),
    ).toBe("JSON is 70000 bytes; the limit is 65536 bytes")
  })

  test("explains a syntax failure with the parser message", () => {
    expect(
      describeJsonLiteralProblem({
        code: "invalidSyntax",
        detail: "Unexpected end of JSON input",
      }),
    ).toBe("Invalid JSON: Unexpected end of JSON input")
  })
})

describe("normalizeGlobalVariableName", () => {
  test("trims and uppercases, always", () => {
    expect(normalizeGlobalVariableName("  configuracion  ")).toBe(
      "CONFIGURACION",
    )
    expect(normalizeGlobalVariableName("Configuracion")).toBe("CONFIGURACION")
  })
})
