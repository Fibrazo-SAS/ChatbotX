import { describe, expect, test } from "vitest"
import { pickAutoAssignKey } from "../src/integration/handlers/auto-assign-priority"

describe("pickAutoAssignKey", () => {
  test("keeps legacy fewest-conversations ordering when disabled", () => {
    expect(
      pickAutoAssignKey(
        { u_1: { count: 5 }, u_2: { count: 2 } },
        new Map([["1", 0]]),
        false,
      ),
    ).toBe("u_2")
  })

  test("prefers the user in fewer queues before conversation count", () => {
    expect(
      pickAutoAssignKey(
        { u_1: { count: 1 }, u_2: { count: 9 } },
        new Map([
          ["1", 3],
          ["2", 1],
        ]),
        true,
      ),
    ).toBe("u_2")
  })

  test("breaks queue ties by conversation count and keeps first on full ties", () => {
    expect(
      pickAutoAssignKey(
        { u_1: { count: 4 }, u_2: { count: 2 } },
        new Map([
          ["1", 1],
          ["2", 1],
        ]),
        true,
      ),
    ).toBe("u_2")
    expect(
      pickAutoAssignKey(
        { u_1: { count: 2 }, u_2: { count: 2 } },
        new Map([
          ["1", 1],
          ["2", 1],
        ]),
        true,
      ),
    ).toBe("u_1")
  })

  test("keeps legacy ordering for mixed user and team candidates", () => {
    expect(
      pickAutoAssignKey(
        { u_1: { count: 5 }, t_2: { count: 1 } },
        new Map([["1", 0]]),
        true,
      ),
    ).toBe("t_2")
  })
})
