// @vitest-environment node
import { describe, expect, test } from "vitest"
import {
  markerDraft,
  markerTimelineRange,
  parseMarkerDraft,
  parseMarkerSeconds,
} from "../src/features/inactivity-markers/draft"

describe("marker drafts", () => {
  test("starts missing countries without a marker or invented times", () => {
    expect(markerDraft("CO")).toEqual({
      countryCode: "CO",
      mode: "none",
      graySeconds: "",
      greenSeconds: "",
      yellowSeconds: "",
      redSeconds: "",
    })
    expect(parseMarkerDraft(markerDraft("CO")).data).toEqual({
      countryCode: "CO",
      mode: "none",
      graySeconds: null,
      greenSeconds: null,
      yellowSeconds: null,
      redSeconds: null,
    })
  })
  test("retains actual saved zeros and thresholds", () => {
    expect(
      markerDraft("CO", {
        countryCode: "CO",
        mode: "agent",
        graySeconds: 0,
        greenSeconds: 1,
        yellowSeconds: 2,
        redSeconds: 3,
      }),
    ).toMatchObject({
      mode: "agent",
      graySeconds: "0",
      greenSeconds: "1",
      yellowSeconds: "2",
      redSeconds: "3",
    })
  })
  test.each([
    "-1",
    "0.1",
    "1e3",
    "abc",
    " ",
    "9007199254740992",
    "Infinity",
  ])("rejects invalid numeric input %s", (input) => {
    expect(parseMarkerSeconds(input)).toBeUndefined()
    expect(
      parseMarkerDraft({ ...markerDraft("CO"), graySeconds: input }).success,
    ).toBe(false)
  })
  test("does not coerce an empty value into zero", () => {
    expect(parseMarkerSeconds("")).toBeNull()
    expect(parseMarkerSeconds("0")).toBe(0)
    expect(parseMarkerSeconds("9007199254740991")).toBe(Number.MAX_SAFE_INTEGER)
  })
  test("shows the agreed inclusive threshold ranges for Argentina", () => {
    const argentina = {
      ...markerDraft("AR"),
      graySeconds: "45",
      greenSeconds: "46",
      yellowSeconds: "150",
      redSeconds: "240",
    }

    expect(
      markerTimelineRange("gray", argentina, "More than", "Not configured"),
    ).toBe("0:00 – 0:44")
    expect(
      markerTimelineRange("green", argentina, "More than", "Not configured"),
    ).toBe("0:45 – 2:29")
    expect(
      markerTimelineRange("yellow", argentina, "More than", "Not configured"),
    ).toBe("2:30 – 3:59")
    expect(
      markerTimelineRange("red", argentina, "More than", "Not configured"),
    ).toBe("More than 4:00")
  })
})
