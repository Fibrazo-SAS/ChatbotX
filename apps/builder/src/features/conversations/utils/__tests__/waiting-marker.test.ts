import { describe, expect, test } from "vitest"
import { resolveWaitingMarker } from "../waiting-marker"

const AR = {
  countryCode: "AR",
  mode: "either",
  graySeconds: 45,
  greenSeconds: 46,
  yellowSeconds: 150,
  redSeconds: 240,
} as const
const NOW = Date.parse("2026-11-27T00:00:00Z")

const at = (secondsAgo: number) => new Date(NOW - secondsAgo * 1000)

describe("resolveWaitingMarker", () => {
  test("does not mark when the agent replied last", () => {
    expect(
      resolveWaitingMarker({
        settings: [AR],
        countryCode: "AR",
        lastMessageAt: at(500),
        lastMessageFromContact: false,
        assignedUserId: "agent-1",
        nowMs: NOW,
      }),
    ).toBeNull()
  })

  test("uses the country's thresholds and never applies gray", () => {
    const base = {
      settings: [AR],
      countryCode: "AR",
      lastMessageFromContact: true,
      assignedUserId: null,
      nowMs: NOW,
    }
    expect(resolveWaitingMarker({ ...base, lastMessageAt: at(30) })).toBeNull()
    expect(resolveWaitingMarker({ ...base, lastMessageAt: at(45) })).toBeNull()
    expect(resolveWaitingMarker({ ...base, lastMessageAt: at(46) })).toBe(
      "green",
    )
    expect(resolveWaitingMarker({ ...base, lastMessageAt: at(150) })).toBe(
      "yellow",
    )
    expect(resolveWaitingMarker({ ...base, lastMessageAt: at(240) })).toBe(
      "red",
    )
  })

  test("ignores countries without configuration and unknown country codes", () => {
    const base = {
      lastMessageAt: at(500),
      lastMessageFromContact: true,
      assignedUserId: null,
      nowMs: NOW,
    }
    expect(
      resolveWaitingMarker({ ...base, settings: [], countryCode: "AR" }),
    ).toBeNull()
    expect(
      resolveWaitingMarker({ ...base, settings: [AR], countryCode: null }),
    ).toBeNull()
  })

  test("agent mode requires an assigned human agent", () => {
    const settings = [{ ...AR, mode: "agent" as const }]
    const base = {
      settings,
      countryCode: "AR",
      lastMessageAt: at(500),
      lastMessageFromContact: true,
      nowMs: NOW,
    }
    expect(resolveWaitingMarker({ ...base, assignedUserId: null })).toBeNull()
    expect(resolveWaitingMarker({ ...base, assignedUserId: "agent-1" })).toBe(
      "red",
    )
  })

  test("user mode and none mode", () => {
    const base = {
      countryCode: "AR",
      lastMessageAt: at(500),
      lastMessageFromContact: true,
      assignedUserId: "agent-1",
      nowMs: NOW,
    }
    expect(
      resolveWaitingMarker({
        ...base,
        settings: [{ ...AR, mode: "user" }],
      }),
    ).toBe("red")
    expect(
      resolveWaitingMarker({
        ...base,
        settings: [{ ...AR, mode: "none" }],
      }),
    ).toBeNull()
  })
})
