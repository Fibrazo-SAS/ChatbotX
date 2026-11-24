const UNSAFE_DETAIL_KEY =
  /(token|secret|password|authorization|credential|url|phone|email)/i
const UNSAFE_TEXT =
  /(?:https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|bearer\s+\S+|(?:token|secret|password|authorization|credential|api[_ -]?key)\s*[:=]\s*\S+|\bsk-[a-z0-9_-]{8,}|(?:\+?\d[\d ().-]{7,}\d))/i
const NUMERIC_CODE = /^\d+$/
const FALLBACK_ERROR = "The API channel reported a delivery failure"

const safeText = (value: string, limit: number) => {
  const bounded = value.slice(0, limit)
  return UNSAFE_TEXT.test(bounded) ? "[redacted]" : bounded
}

const safeCode = (value: unknown): string | number | undefined => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value
  }
  if (typeof value === "string") {
    const bounded = value.slice(0, 128)
    if (
      bounded.trim() &&
      (!UNSAFE_TEXT.test(bounded) || NUMERIC_CODE.test(bounded))
    ) {
      return bounded
    }
  }
}

export function sanitizeApiReceiptError(value: unknown) {
  const input =
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}
  const code = safeCode(input.code)
  const subcode = safeCode(input.subcode)
  const details: Record<string, string | number | boolean | null> = {}
  if (
    typeof input.details === "object" &&
    input.details !== null &&
    !Array.isArray(input.details)
  ) {
    for (const [key, detail] of Object.entries(input.details)) {
      if (Object.keys(details).length >= 12) {
        break
      }
      if (UNSAFE_DETAIL_KEY.test(key)) {
        continue
      }
      if (typeof detail === "string") {
        details[key.slice(0, 64)] = safeText(detail, 1000)
      } else if (
        detail === null ||
        typeof detail === "boolean" ||
        (typeof detail === "number" && Number.isFinite(detail))
      ) {
        details[key.slice(0, 64)] = detail
      }
    }
  }
  const reportedMessage = typeof value === "string" ? value : input.message
  const message =
    typeof reportedMessage === "string" && reportedMessage.trim()
      ? safeText(reportedMessage, 4000)
      : FALLBACK_ERROR
  return {
    source: "provider" as const,
    provider: "api",
    ...(code === undefined ? {} : { code }),
    ...(subcode === undefined ? {} : { subcode }),
    ...(typeof input.httpStatus === "number" &&
    Number.isInteger(input.httpStatus) &&
    input.httpStatus >= 100 &&
    input.httpStatus <= 599
      ? { httpStatus: input.httpStatus }
      : {}),
    message,
    ...(Object.keys(details).length ? { details } : {}),
  }
}
