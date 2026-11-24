"use client"

import { type ReactNode, useEffect, useRef } from "react"
import type { MessageResourceWithRelations } from "@/features/messages/schema/resource"

export function ObservedMessage({
  children,
  message,
  onRead,
  open,
}: {
  children: ReactNode
  message: MessageResourceWithRelations
  onRead: (message: MessageResourceWithRelations, status: "read") => void
  open: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (
      !(
        open &&
        ref.current &&
        typeof IntersectionObserver !== "undefined" &&
        typeof IntersectionObserverEntry !== "undefined" &&
        "isVisible" in IntersectionObserverEntry.prototype
      )
    ) {
      return
    }
    let visible = false
    const acknowledge = () => {
      if (visible && document.visibilityState === "visible") {
        onRead(message, "read")
      }
    }
    const element = ref.current
    let observer: IntersectionObserver
    try {
      observer = new IntersectionObserver(
        (entries) => {
          visible = entries.some(
            (entry) =>
              entry.isIntersecting &&
              entry.intersectionRatio > 0 &&
              (entry as IntersectionObserverEntry & { isVisible: boolean })
                .isVisible,
          )
          acknowledge()
        },
        { trackVisibility: true, delay: 100 } as IntersectionObserverInit,
      )
    } catch {
      // Fail closed on browsers with incomplete visibility-tracking support.
      return
    }
    const onVisibilityChange = () => {
      visible = false
      observer.unobserve(element)
      if (document.visibilityState === "visible") {
        observer.observe(element)
      }
    }
    document.addEventListener("visibilitychange", onVisibilityChange)
    if (document.visibilityState === "visible") {
      observer.observe(element)
    }
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange)
      observer.disconnect()
    }
  }, [message, onRead, open])
  return <div ref={ref}>{children}</div>
}
