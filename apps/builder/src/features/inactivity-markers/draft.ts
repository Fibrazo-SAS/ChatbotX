import {
  type InactivityMarkerMode,
  type InactivityMarkerSettings,
  inactivityMarkerSettingsSchema,
} from "@chatbotx.io/database/partials"
import { formatMarkerDuration } from "@chatbotx.io/utils/inactivity-marker"

export type MarkerDraft = {
  countryCode: string
  mode: InactivityMarkerMode
  graySeconds: string
  greenSeconds: string
  yellowSeconds: string
  redSeconds: string
}

const DIGITS_ONLY = /^\d+$/

export const markerColors = ["gray", "green", "yellow", "red"] as const
export type MarkerColor = (typeof markerColors)[number]

export function markerDraft(
  countryCode: string,
  settings?: InactivityMarkerSettings,
): MarkerDraft {
  return {
    countryCode,
    mode: settings?.mode ?? "none",
    graySeconds: settings?.graySeconds?.toString() ?? "",
    greenSeconds: settings?.greenSeconds?.toString() ?? "",
    yellowSeconds: settings?.yellowSeconds?.toString() ?? "",
    redSeconds: settings?.redSeconds?.toString() ?? "",
  }
}

export function parseMarkerSeconds(value: string): number | null | undefined {
  if (value === "") {
    return null
  }
  if (!DIGITS_ONLY.test(value)) {
    return
  }
  const number = Number(value)
  return Number.isSafeInteger(number) ? number : undefined
}

export function parseMarkerDraft(draft: MarkerDraft) {
  return inactivityMarkerSettingsSchema.safeParse({
    countryCode: draft.countryCode,
    mode: draft.mode,
    graySeconds: parseMarkerSeconds(draft.graySeconds),
    greenSeconds: parseMarkerSeconds(draft.greenSeconds),
    yellowSeconds: parseMarkerSeconds(draft.yellowSeconds),
    redSeconds: parseMarkerSeconds(draft.redSeconds),
  })
}

export function markerTimelineRange(
  color: MarkerColor,
  draft: MarkerDraft,
  redMoreThanLabel: string,
  notConfiguredLabel: string,
): string {
  const format = (value: string) => {
    const seconds = parseMarkerSeconds(value)
    return typeof seconds === "number"
      ? formatMarkerDuration(seconds)
      : notConfiguredLabel
  }
  const endBefore = (value: string) => {
    const seconds = parseMarkerSeconds(value)
    return typeof seconds === "number"
      ? formatMarkerDuration(Math.max(0, seconds - 1))
      : notConfiguredLabel
  }
  const start = {
    gray: "0:00",
    green: format(draft.graySeconds),
    yellow: format(draft.yellowSeconds),
    red: format(draft.redSeconds),
  }[color]
  if (color === "red") {
    return `${redMoreThanLabel} ${start}`
  }
  const end = {
    gray: endBefore(draft.graySeconds),
    green: endBefore(draft.yellowSeconds),
    yellow: endBefore(draft.redSeconds),
  } satisfies Record<Exclude<MarkerColor, "red">, string>
  return `${start} – ${end[color]}`
}
