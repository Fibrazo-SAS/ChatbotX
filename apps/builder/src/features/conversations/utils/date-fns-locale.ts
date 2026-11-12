import type { Locale as DateFnsLocale } from "date-fns"
import { enUS, es, pt, ptBR } from "date-fns/locale"
import { type Locale, resolveLocale } from "@/i18n/config"

// DayPicker defaults to en-US. Map the app locale so the custom range picker
// renders month/day names and the week start in the user's language.
const dateFnsLocaleByLocale = {
  en: enUS,
  es,
  "pt-BR": ptBR,
  "pt-PT": pt,
} as const satisfies Record<Locale, DateFnsLocale>

export const resolveDateFnsLocale = (locale: string): DateFnsLocale =>
  dateFnsLocaleByLocale[resolveLocale(locale)]
