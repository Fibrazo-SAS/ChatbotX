"use client"

import EmojiPicker from "emoji-picker-react"
import { useLocale, useTranslations } from "next-intl"
import { type ComponentProps, useEffect, useState } from "react"

type EmojiData = NonNullable<ComponentProps<typeof EmojiPicker>["emojiData"]>

function pickerLanguage(locale: string): "es" | "pt" | "en" {
  if (locale.startsWith("es")) {
    return "es"
  }
  return locale.startsWith("pt") ? "pt" : "en"
}

export default function LocalizedEmojiPicker(
  props: ComponentProps<typeof EmojiPicker>,
) {
  const locale = useLocale()
  const t = useTranslations("quickReplies.emojiPicker")
  const toolbarT = useTranslations("quickReplies.toolbar")
  const language = pickerLanguage(locale)
  const [loaded, setLoaded] = useState<{
    language: string
    data?: EmojiData
    failed?: boolean
  }>()

  useEffect(() => {
    if (language === "en") {
      return
    }
    let active = true
    const request =
      language === "es"
        ? import("emoji-picker-react/data/emojis-es")
        : import("emoji-picker-react/data/emojis-pt")
    request
      .then(({ default: data }) => {
        if (active) {
          setLoaded({ language, data: data as EmojiData })
        }
      })
      .catch(() => {
        if (active) {
          setLoaded({ language, failed: true })
        }
      })
    return () => {
      active = false
    }
  }, [language])

  if (language !== "en" && loaded?.language !== language) {
    return <div className="p-4 text-sm">{t("loading")}</div>
  }
  if (loaded?.language === language && loaded.failed) {
    return <div className="p-4 text-sm">{t("loadingError")}</div>
  }

  return (
    <EmojiPicker
      {...props}
      emojiData={language === "en" ? undefined : loaded?.data}
      labels={{
        searchPlaceholder: t("searchPlaceholder"),
        searchLabel: t("searchLabel"),
        searchClear: t("searchClear"),
        searchResultsNone: t("searchResultsNone"),
        searchResultsOne: t("searchResultsOne"),
        searchResultsMany: t("searchResultsMany"),
        categoryNavigation: t("categoryNavigation"),
        reactions: t("reactions"),
        expandReactions: t("expandReactions"),
        loading: t("loading"),
        loadingError: t("loadingError"),
        retryLoading: t("retryLoading"),
        skinToneNeutral: t("skinToneNeutral"),
        skinToneLight: t("skinToneLight"),
        skinToneMediumLight: t("skinToneMediumLight"),
        skinToneMedium: t("skinToneMedium"),
        skinToneMediumDark: t("skinToneMediumDark"),
        skinToneDark: t("skinToneDark"),
      }}
      previewConfig={{
        ...props.previewConfig,
        defaultCaption: toolbarT("emoji"),
      }}
    />
  )
}
