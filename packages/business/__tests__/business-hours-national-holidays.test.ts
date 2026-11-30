import { describe, expect, test } from "vitest"
import { getNationalPublicHolidayDates } from "../src/business-hours/national-holidays"

describe("getNationalPublicHolidayDates", () => {
  test.each([
    ["AR", "America/Argentina/Buenos_Aires"],
    ["CO", "America/Bogota"],
  ])("returns national public holidays for %s", (country, timezone) => {
    const dates = getNationalPublicHolidayDates({
      country,
      timezone,
      at: new Date("2026-06-01T12:00:00.000Z"),
    })

    expect(dates).toContain("2026-01-01")
    expect(dates).toContain("2026-12-25")
    expect(dates).toEqual([...new Set(dates)].sort())
  })

  test("selects the year using the workspace timezone near New Year", () => {
    const beforeMidnightInBogota = getNationalPublicHolidayDates({
      country: "CO",
      timezone: "America/Bogota",
      at: new Date("2027-01-01T04:30:00.000Z"),
    })
    const afterMidnightInBogota = getNationalPublicHolidayDates({
      country: "CO",
      timezone: "America/Bogota",
      at: new Date("2027-01-01T05:30:00.000Z"),
    })

    expect(beforeMidnightInBogota).toContain("2026-01-01")
    expect(beforeMidnightInBogota).not.toContain("2027-01-01")
    expect(afterMidnightInBogota).toContain("2027-01-01")
  })

  test.each([
    null,
    undefined,
    "unknown",
    "ZZ",
  ])("returns no dates for an unavailable country (%s)", (country) => {
    expect(
      getNationalPublicHolidayDates({
        country,
        timezone: "America/Bogota",
        at: new Date("2026-06-01T12:00:00.000Z"),
      }),
    ).toEqual([])
  })
})
