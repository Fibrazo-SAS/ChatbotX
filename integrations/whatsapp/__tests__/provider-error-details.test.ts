import { describe, expect, test } from "vitest"
import { mapToChannelError } from "../src/lib/error-mapper"

describe("mapToChannelError", () => {
  test("retains original provider code, message, and safe details", async () => {
    const error = mapToChannelError({
      code: 987_654_321,
      error_data: { details: "A field value was rejected" },
      error_user_title: "Unable to deliver",
      fbtrace_id: "trace-1",
      message: "Provider rejected the request",
      type: "GraphMethodException",
    })

    const data = await error.getErrorData()

    expect(data.code).toBe(987_654_321)
    expect(data.message).toBe("Provider rejected the request")
    expect(data.details).toEqual({
      userTitle: "Unable to deliver",
      userMessage: "A field value was rejected",
      fbtraceId: "trace-1",
    })
  })
})
