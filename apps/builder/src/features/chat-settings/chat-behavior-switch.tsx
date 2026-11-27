"use client"

import type { ChatSettingField } from "@chatbotx.io/business"
import { Button } from "@chatbotx.io/ui/components/ui/button"
import { Card } from "@chatbotx.io/ui/components/ui/card"
import { Loader2Icon } from "lucide-react"
import { useTranslations } from "next-intl"
import { useState, useTransition } from "react"
import { saveChatSettingFieldAction } from "./actions/settings"

export function ChatBehaviorSwitch({
  workspaceId,
  field,
  initialEnabled,
}: {
  workspaceId: string
  field: ChatSettingField
  initialEnabled: boolean
}) {
  const t = useTranslations("chatSettings.behavior")
  const [enabled, setEnabled] = useState(initialEnabled)
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState("")

  const toggle = () => {
    if (pending) {
      return
    }
    const next = !enabled
    setEnabled(next)
    setError("")
    startTransition(async () => {
      try {
        const result = await saveChatSettingFieldAction.bind(
          null,
          workspaceId,
        )({ field, enabled: next })
        if (
          !(result?.data && !(result.serverError || result.validationErrors))
        ) {
          setEnabled(!next)
          setError(t("saveFailed"))
        }
      } catch {
        setEnabled(!next)
        setError(t("saveFailed"))
      }
    })
  }

  return (
    <Card className="flex-row flex-wrap items-center justify-between gap-4 rounded-xl border-slate-200 px-5 py-4 shadow-xs">
      <div className="min-w-0">
        <h2 className="font-semibold text-slate-900 text-sm">
          {t(`${field}.title`)}
        </h2>
        <p className="mt-0.5 max-w-2xl text-muted-foreground text-xs">
          {t(`${field}.description`)}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {pending && <Loader2Icon aria-hidden className="size-4 animate-spin" />}
        <Button
          aria-checked={enabled}
          aria-label={t(`${field}.title`)}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center justify-start rounded-full border-2 border-transparent p-0 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
            enabled ? "bg-[#2F7D4C]" : "bg-slate-200"
          }`}
          disabled={pending}
          onClick={toggle}
          role="switch"
          type="button"
          variant="ghost"
        >
          <span
            aria-hidden
            className={`pointer-events-none inline-block size-4 transform rounded-full bg-white shadow-sm transition-transform ${
              enabled ? "ltr:translate-x-4 rtl:-translate-x-4" : "translate-x-0"
            }`}
          />
          <span className="sr-only">
            {enabled ? t("enabled") : t("disabled")}
          </span>
        </Button>
      </div>
      {error && (
        <p className="w-full text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
    </Card>
  )
}
