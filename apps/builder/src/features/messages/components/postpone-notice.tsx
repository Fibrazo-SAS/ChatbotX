"use client"

import { format } from "date-fns"
import { CheckCircle2 } from "lucide-react"
import { useTranslations } from "next-intl"
import { useChatStore } from "@/features/chat/store/chat-store-provider"

export function PostponeNotice({
  conversation,
}: {
  conversation: {
    id: string
    assignedUserId: string | null
    postponedUntil: Date | null
  }
}) {
  const t = useTranslations("postponeChat")
  const hours = useChatStore((state) => state.postponeNotices[conversation.id])
  const postponedUntil = conversation.postponedUntil
    ? new Date(conversation.postponedUntil)
    : null

  if (!(hours && postponedUntil && postponedUntil > new Date())) {
    return null
  }

  return (
    <div
      aria-atomic="true"
      aria-live="polite"
      className="pointer-events-none absolute end-4 top-14 z-30 flex max-w-[calc(100%-2rem)] items-start gap-2.5 rounded-lg border border-[#6EE7B7] bg-[#E6F4EA] px-3.5 py-2.5 text-[#14532D] shadow-md dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100"
      role="status"
    >
      <CheckCircle2
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-[#15803D] dark:text-emerald-400"
      />
      <div className="leading-snug">
        <p className="font-semibold text-xs">{t("successTitle", { hours })}</p>
        <p className="mt-0.5 text-[11px]">
          {t(
            conversation.assignedUserId
              ? "successDescription"
              : "unassignedSuccessDescription",
            {
              time: format(postponedUntil, "HH:mm"),
            },
          )}
        </p>
      </div>
    </div>
  )
}
