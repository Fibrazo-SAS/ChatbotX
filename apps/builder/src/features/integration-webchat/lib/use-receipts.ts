"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { MessageResource } from "@/features/messages/schema/resource"
import { getClientEmbeddingOrigin } from "./authorized-domain"

type Receipt = {
  attemptId: string
  id: string
  createdAt: string
  status: "delivered" | "read"
}

const ATTEMPT_ID = /^[A-Za-z0-9_-]{1,128}$/

export function observedReceipt(
  message: MessageResource,
  status: Receipt["status"],
): Receipt | null {
  const attributes = message.contentAttributes as
    | { delivery?: unknown }
    | null
    | undefined
  const delivery = attributes?.delivery as
    | {
        version?: unknown
        channel?: unknown
        attemptId?: unknown
      }
    | undefined
  const attemptId = delivery?.attemptId
  if (
    message.messageType !== "outgoing" ||
    message.type !== "message" ||
    message.deletedAt ||
    delivery?.version !== 1 ||
    delivery.channel !== "webchat" ||
    typeof attemptId !== "string" ||
    !ATTEMPT_ID.test(attemptId)
  ) {
    return null
  }
  const time = new Date(message.createdAt)
  if (Number.isNaN(time.getTime())) {
    return null
  }
  return {
    attemptId,
    id: message.id,
    createdAt: time.toISOString(),
    status,
  }
}

const receiptKey = (receipt: Receipt) =>
  JSON.stringify([receipt.id, receipt.createdAt, receipt.attemptId])

export function sameReceiptOrigin(candidate: string, expected: string) {
  try {
    if (candidate === "null" || expected === "null") {
      return false
    }
    const originApi = (
      globalThis as typeof globalThis & {
        Origin?: {
          from: (value: string) => { isSameOrigin: (other: unknown) => boolean }
        }
      }
    ).Origin
    if (originApi) {
      return originApi.from(candidate).isSameOrigin(originApi.from(expected))
    }
    const candidateOrigin = new URL(candidate).origin
    return (
      candidateOrigin !== "null" && candidateOrigin === new URL(expected).origin
    )
  } catch {
    return false
  }
}

export function useWidgetVisibility(parentOrigin?: string | null) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (window.parent === window) {
      setOpen(true)
      return
    }
    let origin: string
    try {
      origin = new URL(parentOrigin ?? "").origin
      if (origin === "null") {
        return
      }
    } catch {
      return
    }
    const receive = (event: MessageEvent) => {
      if (
        event.source === window.parent &&
        sameReceiptOrigin(event.origin, origin) &&
        event.data?.type === "ahc:visibility"
      ) {
        setOpen(event.data.open === true && event.data.visible === true)
      }
    }
    window.addEventListener("message", receive)
    window.parent.postMessage({ type: "ahc:visibility-ready" }, origin)
    return () => window.removeEventListener("message", receive)
  }, [parentOrigin])
  return open
}

export function useReceipts(input: {
  accessToken: string | null
  receiptCapability: string | null
  guestConversationId: string | null
  webchatId: string
  workspaceId: string
}) {
  const pending = useRef(new Map<string, Receipt>())
  const completed = useRef(new Map<string, Receipt["status"]>())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlight = useRef(false)
  const [generation, setGeneration] = useState(0)

  const enqueue = useCallback(
    (message: MessageResource, status: Receipt["status"]) => {
      if (
        !(
          input.receiptCapability &&
          input.accessToken &&
          input.guestConversationId
        )
      ) {
        return
      }
      const receipt = observedReceipt(message, status)
      if (!receipt) {
        return
      }
      const key = receiptKey(receipt)
      const existing = pending.current.get(key)
      const done = completed.current.get(key)
      if (done === "read" || (done === "delivered" && status === "delivered")) {
        return
      }
      if (existing?.status === "read" && status === "delivered") {
        return
      }
      pending.current.set(key, receipt)
      setGeneration((value) => value + 1)
    },
    [input.accessToken, input.guestConversationId, input.receiptCapability],
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: generation wakes the serialized receipt pump.
  useEffect(() => {
    if (
      !(
        input.accessToken &&
        input.receiptCapability &&
        input.guestConversationId
      )
    ) {
      return
    }
    const receipt = pending.current.values().next().value
    if (!receipt || timer.current || inFlight.current) {
      return
    }
    let canceled = false
    const key = receiptKey(receipt)
    timer.current = setTimeout(async () => {
      timer.current = null
      inFlight.current = true
      let retry = false
      try {
        const response = await fetch("/api/guest/messages", {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${input.accessToken}`,
            "Content-Type": "application/json",
            "X-Webchat-Receipt": input.receiptCapability as string,
          },
          body: JSON.stringify({
            ...receipt,
            workspaceId: input.workspaceId,
            webchatId: input.webchatId,
            guestConversationId: input.guestConversationId,
            parentOrigin: getClientEmbeddingOrigin(),
          }),
        })
        if (response.ok) {
          completed.current.set(key, receipt.status)
          if (pending.current.get(key)?.status === receipt.status) {
            pending.current.delete(key)
          }
        } else if (
          response.status === 409 ||
          response.status === 429 ||
          response.status >= 500
        ) {
          retry = true
        } else {
          pending.current.delete(key)
        }
      } catch {
        retry = true
      }
      inFlight.current = false
      if (!canceled) {
        timer.current = setTimeout(
          () => {
            timer.current = null
            setGeneration((value) => value + 1)
          },
          retry ? 10_000 : 700,
        )
      } else if (pending.current.size > 0) {
        setGeneration((value) => value + 1)
      }
    }, 0)
    return () => {
      canceled = true
      if (timer.current) {
        clearTimeout(timer.current)
        timer.current = null
      }
    }
  }, [
    generation,
    input.accessToken,
    input.guestConversationId,
    input.receiptCapability,
    input.webchatId,
    input.workspaceId,
  ])

  return enqueue
}
