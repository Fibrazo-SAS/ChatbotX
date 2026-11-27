const SECONDS_PER_MINUTE = 60
const SECONDS_PER_HOUR = 60 * SECONDS_PER_MINUTE
const SECONDS_PER_DAY = 24 * SECONDS_PER_HOUR

/** Check only the agreed relationship; other threshold rules remain undecided. */
export function hasValidMarkerThresholdOrder(
  yellowSeconds: number,
  redSeconds: number,
): boolean {
  return (
    Number.isFinite(yellowSeconds) &&
    Number.isFinite(redSeconds) &&
    redSeconds > yellowSeconds
  )
}

/**
 * Format a non-negative whole number of seconds as m:ss, h:mm:ss, or
 * d d hh:mm:ss. Invalid or imprecise inputs are rejected.
 */
export function formatMarkerDuration(seconds: number): string {
  if (!Number.isSafeInteger(seconds) || seconds < 0) {
    throw new RangeError("Duration must be a non-negative safe integer")
  }

  const days = Math.floor(seconds / SECONDS_PER_DAY)
  const hours = Math.floor((seconds % SECONDS_PER_DAY) / SECONDS_PER_HOUR)
  const minutes = Math.floor((seconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE)
  const remainingSeconds = seconds % SECONDS_PER_MINUTE
  const paddedMinutes = String(minutes).padStart(2, "0")
  const paddedSeconds = String(remainingSeconds).padStart(2, "0")

  if (days > 0) {
    return `${days} d ${String(hours).padStart(2, "0")}:${paddedMinutes}:${paddedSeconds}`
  }
  if (hours > 0) {
    return `${hours}:${paddedMinutes}:${paddedSeconds}`
  }
  return `${minutes}:${paddedSeconds}`
}
