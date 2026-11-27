import { describe, expect, it } from "vitest"
import {
  formatMarkerDuration,
  hasValidMarkerThresholdOrder,
} from "../inactivity-marker"

describe("hasValidMarkerThresholdOrder", () => {
  it("accepts red strictly greater than yellow", () => {
    expect(hasValidMarkerThresholdOrder(10, 11)).toBe(true)
    expect(hasValidMarkerThresholdOrder(0, 1)).toBe(true)
  })

  it("rejects red equal to or below yellow", () => {
    expect(hasValidMarkerThresholdOrder(10, 10)).toBe(false)
    expect(hasValidMarkerThresholdOrder(10, 9)).toBe(false)
  })

  it("rejects non-finite thresholds", () => {
    expect(hasValidMarkerThresholdOrder(Number.NaN, 10)).toBe(false)
    expect(hasValidMarkerThresholdOrder(10, Number.NaN)).toBe(false)
    expect(hasValidMarkerThresholdOrder(10, Number.POSITIVE_INFINITY)).toBe(
      false,
    )
    expect(hasValidMarkerThresholdOrder(Number.NEGATIVE_INFINITY, 10)).toBe(
      false,
    )
  })
})

describe("formatMarkerDuration", () => {
  it.each([
    [0, "0:00"],
    [9, "0:09"],
    [59, "0:59"],
    [60, "1:00"],
    [724, "12:04"],
    [3599, "59:59"],
    [3600, "1:00:00"],
    [3920, "1:05:20"],
    [86_399, "23:59:59"],
    [86_400, "1 d 00:00:00"],
    [616_328, "7 d 03:12:08"],
  ])("formats %i seconds as %s", (seconds, expected) => {
    expect(formatMarkerDuration(seconds)).toBe(expected)
  })

  it.each([
    -1,
    0.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
  ])("rejects invalid duration %s", (seconds) => {
    expect(() => formatMarkerDuration(seconds)).toThrow(RangeError)
  })
})
