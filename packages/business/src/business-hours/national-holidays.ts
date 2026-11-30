import { resolveFilterTimezone } from "@chatbotx.io/utils"
import { formatInTimeZone } from "date-fns-tz"
import Holidays from "date-holidays"

const UNKNOWN_COUNTRY = "unknown"

/**
 * Returns national public holiday dates for the current calendar year in the
 * workspace timezone. Region-specific observances are intentionally excluded.
 * Unsupported or unconfigured countries fall back to the existing manual flow.
 */
export function getNationalPublicHolidayDates(props: {
  country: string | null | undefined
  timezone: string
  at?: Date
}): string[] {
  const { country, timezone, at = new Date() } = props
  if (!country || country === UNKNOWN_COUNTRY) {
    return []
  }

  const resolvedTimezone = resolveFilterTimezone(timezone)
  const year = Number(formatInTimeZone(at, resolvedTimezone, "yyyy"))

  try {
    return [
      ...new Set(
        new Holidays(country, { timezone: resolvedTimezone })
          .getHolidays(year)
          .filter((holiday) => holiday.type === "public")
          .map((holiday) => holiday.date.slice(0, 10)),
      ),
    ].sort()
  } catch {
    return []
  }
}
