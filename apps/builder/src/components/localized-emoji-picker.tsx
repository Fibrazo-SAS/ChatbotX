"use client"

import EmojiPicker, {
  Categories,
  type CategoryConfig,
} from "emoji-picker-react"
import { useLocale, useTranslations } from "next-intl"
import { type ComponentProps, useEffect, useMemo, useState } from "react"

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

  // Los nombres de categoría salen de nuestro i18n, no del dataset: así la
  // cabecera del picker queda en el idioma de la app aunque el chunk del
  // dataset localizado no cargue (antes caía en silencio al inglés).
  const categories = useMemo<CategoryConfig[]>(
    () => [
      { category: Categories.SUGGESTED, name: t("categories.suggested") },
      { category: Categories.CUSTOM, name: t("categories.custom") },
      {
        category: Categories.SMILEYS_PEOPLE,
        name: t("categories.smileysPeople"),
      },
      {
        category: Categories.ANIMALS_NATURE,
        name: t("categories.animalsNature"),
      },
      { category: Categories.FOOD_DRINK, name: t("categories.foodDrink") },
      {
        category: Categories.TRAVEL_PLACES,
        name: t("categories.travelPlaces"),
      },
      { category: Categories.ACTIVITIES, name: t("categories.activities") },
      { category: Categories.OBJECTS, name: t("categories.objects") },
      { category: Categories.SYMBOLS, name: t("categories.symbols") },
      { category: Categories.FLAGS, name: t("categories.flags") },
    ],
    [t],
  )

  if (language !== "en" && loaded?.language !== language) {
    return <div className="p-4 text-sm">{t("loading")}</div>
  }
  if (loaded?.language === language && loaded.failed) {
    return <div className="p-4 text-sm">{t("loadingError")}</div>
  }

  return (
    <EmojiPicker
      {...props}
      categories={categories}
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
