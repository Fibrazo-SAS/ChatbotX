import { z } from "zod"

/**
 * See this package's README ("Exception: cross-cutting product enums") for why
 * a product enum lives in a generic-utils package: `@chatbotx.io/flow-config`
 * needs it for the flow-export custom-field manifest without depending on
 * `@chatbotx.io/database` (database already depends on flow-config).
 *
 * `@chatbotx.io/database/partials` re-exports this, so existing importers there
 * keep working unchanged. Mirrors the `channelTypes` precedent in `./channel.ts`.
 */
export const customFieldTypes = z.enum([
  "shortText",
  "email",
  "phoneNumber",
  "number",
  "date",
  "datetime",
  "boolean",
  "longText",
  "json",
])
export type CustomFieldType = z.infer<typeof customFieldTypes>

/**
 * Canonical `(type, name)` identity used to match a flow export's custom-field
 * manifest against the target workspace's existing fields.
 *
 * Case- and whitespace-insensitive: the export carries whatever casing the
 * source workspace used, and an exact-case match would mint a duplicate field
 * on every casing drift. `type` is part of the key because the DB's unique
 * index is on `(workspaceId, type, name)` — two fields may share a name if
 * their types differ.
 *
 * Lives here, beside the enum, because both `customFieldService` (which builds
 * the resolved map) and `flowService` (which looks up into it) must fold keys
 * identically — two private copies would silently diverge and break the
 * lookup.
 */
export const customFieldResolutionKey = (field: {
  name: string
  type: CustomFieldType
}): string => `${field.type}:${field.name.trim().toLowerCase()}`

// Boolean vocabulary = Postgres's own boolean input literals, so a stored
// value is always castable with `::boolean`. Shared by write-side
// normalization (business), the contact-filter SQL guard (database), and
// import/JS validation — one source, no drift.
export const BOOLEAN_TRUTHY_LITERALS = [
  "t",
  "true",
  "y",
  "yes",
  "on",
  "1",
] as const
export const BOOLEAN_FALSY_LITERALS = [
  "f",
  "false",
  "n",
  "no",
  "off",
  "0",
] as const

/** Regex source for the SQL guard: `lower(btrim(value)) ~ '<this>'`. */
export const BOOLEAN_LITERAL_PATTERN_SOURCE = `^(${[
  ...BOOLEAN_TRUTHY_LITERALS,
  ...BOOLEAN_FALSY_LITERALS,
].join("|")})$`

const TRUTHY = new Set<string>(BOOLEAN_TRUTHY_LITERALS)
const FALSY = new Set<string>(BOOLEAN_FALSY_LITERALS)

/** Strict: recognized literal → "true"/"false", anything else → null (callers skip/reject). */
export const canonicalBooleanLiteral = (
  raw: string,
): "true" | "false" | null => {
  const literal = raw.trim().toLowerCase()
  if (TRUTHY.has(literal)) {
    return "true"
  }
  return FALSY.has(literal) ? "false" : null
}

/**
 * Generous: blank/falsy literal → "false", everything else → "true".
 * Never throws — flow/trigger writes carry arbitrary user text and a chatbot
 * must not crash on it.
 */
export const coerceBooleanLiteral = (raw: string): "true" | "false" => {
  const literal = raw.trim().toLowerCase()
  return literal.length === 0 || FALSY.has(literal) ? "false" : "true"
}

/**
 * Number canonicalizer: whatever JS `Number()` accepts ("+1", "1.", "1e3",
 * "0x10") → canonical decimal string ("007" → "7"); blank or non-finite →
 * null (callers decide: throw, skip, or "unset").
 */
export const canonicalNumberLiteral = (raw: string): string | null => {
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    return null
  }
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? String(parsed) : null
}

/**
 * Byte ceiling for a `json`-typed value. Generous on purpose: a workspace
 * configuration or a contact payload is far larger than a text field, and the
 * whole point of the type is holding structured data. Measured in UTF-8 bytes,
 * not characters, so the limit matches what actually reaches the API/database.
 */
export const CUSTOM_FIELD_JSON_MAX_BYTES = 64 * 1024

/**
 * Canonical storage form of a workspace-wide global variable name. Names are
 * ALWAYS uppercase, which also keeps them impossible to confuse with a system
 * field (`first_name`, `email`, … are lowercase by definition).
 */
export const normalizeGlobalVariableName = (name: string): string =>
  name.trim().toUpperCase()

export type JsonLiteralProblem =
  | { code: "tooLarge"; actualBytes: number; limitBytes: number }
  | { code: "invalidSyntax"; detail: string }

export type JsonLiteralResult =
  | { ok: true; serialized: string }
  | { ok: false; problem: JsonLiteralProblem }

const utf8Bytes = (value: string): number =>
  new TextEncoder().encode(value).length

/**
 * Parses and canonicalizes a `json` value. Blank is NOT handled here — callers
 * decide whether blank means "unset" (write paths) or "invalid" (message
 * rendering). Valid input is re-serialized so storage is deterministic
 * (stable key order, no stray whitespace), which keeps equality filters on the
 * stored text predictable.
 *
 * Returns the failure detail (including the engine's syntax message) instead
 * of a bare `null`, because callers must surface WHY a value was rejected.
 */
export const parseJsonLiteral = (raw: string): JsonLiteralResult => {
  const bytes = utf8Bytes(raw)
  if (bytes > CUSTOM_FIELD_JSON_MAX_BYTES) {
    return {
      ok: false,
      problem: {
        code: "tooLarge",
        actualBytes: bytes,
        limitBytes: CUSTOM_FIELD_JSON_MAX_BYTES,
      },
    }
  }

  try {
    return { ok: true, serialized: JSON.stringify(JSON.parse(raw)) }
  } catch (error) {
    return {
      ok: false,
      problem: {
        code: "invalidSyntax",
        detail: error instanceof Error ? error.message : "Invalid JSON",
      },
    }
  }
}

/** Null-returning variant for callers that only branch on validity. */
export const normalizeJsonLiteral = (raw: string): string | null => {
  const parsed = parseJsonLiteral(raw)
  return parsed.ok ? parsed.serialized : null
}

/**
 * Human-readable reason for a rejected JSON value, used in user-facing errors
 * so the author can fix the input instead of guessing what the backend wanted.
 */
export const describeJsonLiteralProblem = (
  problem: JsonLiteralProblem,
): string =>
  problem.code === "tooLarge"
    ? `JSON is ${problem.actualBytes} bytes; the limit is ${problem.limitBytes} bytes`
    : `Invalid JSON: ${problem.detail}`
