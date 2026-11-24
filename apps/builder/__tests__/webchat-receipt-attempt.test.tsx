import { act, useEffect } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, test, vi } from "vitest"
import {
  observedReceipt,
  useReceipts,
} from "@/features/integration-webchat/lib/use-receipts"
import type { MessageResource } from "@/features/messages/schema/resource"

const message = (attemptId = "attempt-a") =>
  ({
    id: "42",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    messageType: "outgoing",
    type: "message",
    deletedAt: null,
    contentAttributes: {
      delivery: {
        version: 1,
        channel: "webchat",
        attemptId,
        revision: 0,
        status: "queued",
        parts: [],
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    },
  }) as unknown as MessageResource

function ReceiptTestClient({ current }: { current: MessageResource }) {
  const enqueue = useReceipts({
    accessToken: "guest-token",
    receiptCapability: "receipt-capability",
    guestConversationId: "1:guest",
    webchatId: "2",
    workspaceId: "1",
  })
  useEffect(() => {
    enqueue(current, "delivered")
  }, [current, enqueue])
  return null
}

describe("webchat observed attempts", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  test("fails closed without a valid observed delivery attempt", () => {
    const original = message()
    expect(
      observedReceipt({ ...original, contentAttributes: null }, "read"),
    ).toBeNull()
    expect(observedReceipt(message(""), "read")).toBeNull()
    expect(observedReceipt(message("attempt with spaces"), "read")).toBeNull()
    expect(observedReceipt(message("a".repeat(129)), "read")).toBeNull()
    const differentChannel = message()
    differentChannel.contentAttributes = {
      delivery: {
        version: 1,
        channel: "whatsapp",
        attemptId: "attempt-a",
        revision: 0,
        status: "queued",
        parts: [],
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    } as unknown as MessageResource["contentAttributes"]
    expect(observedReceipt(differentChannel, "read")).toBeNull()
  })

  test("sends separate acknowledgements for two observed attempts of the same message", async () => {
    vi.useFakeTimers()
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    const fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal("fetch", fetchMock)
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(() =>
      root.render(<ReceiptTestClient current={message("attempt-a")} />),
    )
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body).attemptId).toBe(
      "attempt-a",
    )

    await act(() =>
      root.render(<ReceiptTestClient current={message("attempt-b")} />),
    )
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1].body).attemptId).toBe(
      "attempt-b",
    )
    await act(() => root.unmount())
    container.remove()
  })
})
