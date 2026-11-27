import type { InactivityMarkerSettings } from "@chatbotx.io/database/partials"

export type WaitingMarkerColor = "green" | "yellow" | "red"

/**
 * Card color for an unanswered customer message.
 *
 * The ticket defines the clock as "starts when the customer writes and nobody
 * answers; resets when an agent responds". So the marker only applies while the
 * last message came from the customer, and it runs from that message. Gray is a
 * proposal pending approval and deliberately never applied to live cards.
 *
 * Modes mirror Botmaker's reference: `user` always marks customer inactivity;
 * `agent` marks it only while a human agent owns the conversation; `either`
 * covers both; `none` disables the marker.
 */
export function resolveWaitingMarker({
  settings,
  countryCode,
  lastMessageAt,
  lastMessageFromContact,
  assignedUserId,
  nowMs,
}: {
  settings: InactivityMarkerSettings[]
  countryCode: string | null
  lastMessageAt: Date | string | null
  lastMessageFromContact: boolean
  assignedUserId: string | null
  nowMs: number
}): WaitingMarkerColor | null {
  if (!(countryCode && lastMessageAt && lastMessageFromContact)) {
    return null
  }
  const setting = settings.find((item) => item.countryCode === countryCode)
  if (!setting || setting.mode === "none") {
    return null
  }
  if (setting.mode === "agent" && !assignedUserId) {
    return null
  }
  const startedAt =
    lastMessageAt instanceof Date
      ? lastMessageAt.getTime()
      : new Date(lastMessageAt).getTime()
  if (!Number.isFinite(startedAt)) {
    return null
  }
  const elapsedSeconds = Math.max(0, Math.floor((nowMs - startedAt) / 1000))
  if (setting.redSeconds !== null && elapsedSeconds >= setting.redSeconds) {
    return "red"
  }
  if (
    setting.yellowSeconds !== null &&
    elapsedSeconds >= setting.yellowSeconds
  ) {
    return "yellow"
  }
  if (setting.greenSeconds !== null && elapsedSeconds >= setting.greenSeconds) {
    return "green"
  }
  return null
}
