"use client"

import {
  type InactivityMarkerSettings,
  inactivityMarkerSettingsSchema,
} from "@chatbotx.io/database/partials"
import { ComboboxField } from "@chatbotx.io/ui/components/form/combobox-field"
import { InputField } from "@chatbotx.io/ui/components/form/input-field"
import { SelectField } from "@chatbotx.io/ui/components/form/select-field"
import { Button } from "@chatbotx.io/ui/components/ui/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@chatbotx.io/ui/components/ui/card"
import { Form } from "@chatbotx.io/ui/components/ui/form"
import { cn } from "@chatbotx.io/ui/lib/utils"
import {
  formatMarkerDuration,
  hasValidMarkerThresholdOrder,
} from "@chatbotx.io/utils/inactivity-marker"
import { AlertTriangleIcon, Loader2Icon, MessageSquareIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { useId, useRef, useState, useTransition } from "react"
import { useForm, useWatch } from "react-hook-form"
import {
  allCountryOptions,
  UNKNOWN_COUNTRY,
} from "@/features/workspaces/schema/types"
import { saveInactivityMarkerAction } from "./actions"
import {
  type MarkerColor,
  type MarkerDraft,
  markerColors,
  markerDraft,
  markerTimelineRange,
  parseMarkerDraft,
  parseMarkerSeconds,
} from "./draft"

const countryOptions = allCountryOptions.filter(
  (option) => option.value !== UNKNOWN_COUNTRY,
)
const modeKeys = {
  none: "modes.none",
  user: "modes.user",
  agent: "modes.agent",
  either: "modes.either",
} as const
const colorKeys = {
  gray: "colors.gray",
  green: "colors.green",
  yellow: "colors.yellow",
  red: "colors.red",
} as const
const colorTextStyles = {
  gray: "text-slate-700",
  green: "text-[#2F7D4C]",
  yellow: "text-[#D97706]",
  red: "text-[#C53030]",
} as const
const colorPillStyles = {
  gray: "bg-slate-100 text-slate-700",
  green: "bg-[#E6F4EA] text-[#2F7D4C]",
  yellow: "bg-[#FEF3C7] text-[#B45309]",
  red: "bg-[#FDECEC] text-[#B91C1C]",
} as const
const previewAvatarStyles = {
  gray: "bg-slate-200 text-slate-700",
  green: "bg-[#8DE4AF] text-slate-900",
  yellow: "bg-[#FFB057] text-slate-900",
  red: "bg-[#F45B69] text-white",
} as const
const previewTextStyles = {
  gray: "text-slate-500",
  green: "text-[#2F855A]",
  yellow: "text-[#D97706]",
  red: "text-[#C53030]",
} as const
const previewDotStyles = {
  gray: "bg-slate-400",
  green: "bg-[#2F855A]",
  yellow: "bg-[#D97706]",
  red: "bg-[#C53030]",
} as const
const colorDotStyles = {
  gray: "bg-slate-400",
  green: "bg-[#2F7D4C]",
  yellow: "bg-[#D97706]",
  red: "bg-[#C53030]",
} as const
const colorBarStyles = {
  gray: "bg-slate-300",
  green: "bg-[#6EE7B7]",
  yellow: "bg-[#F6AD55]",
  red: "bg-[#F45B69]",
} as const
const timelineSegmentWidths = {
  gray: "10%",
  green: "34%",
  yellow: "24%",
  red: "32%",
} as const
const thresholdFields = {
  gray: "graySeconds",
  green: "greenSeconds",
  yellow: "yellowSeconds",
  red: "redSeconds",
} as const
const thresholdPromptKeys = {
  gray: "thresholdPrompts.gray",
  green: "thresholdPrompts.green",
  yellow: "thresholdPrompts.yellow",
  red: "thresholdPrompts.red",
} as const
const statusDescriptionKeys = {
  gray: "grayNote",
  green: "statusDescriptions.green",
  yellow: "statusDescriptions.yellow",
  red: "statusDescriptions.red",
} as const
const previewCounts = {
  gray: 1,
  green: 5,
  yellow: 1,
  red: 5,
} as const

export function InactivityMarkers({
  workspaceId,
  initialSettings,
  initialCountryCode,
}: {
  workspaceId: string
  initialSettings: InactivityMarkerSettings[]
  initialCountryCode?: string | null
}) {
  const t = useTranslations("inactivityMarkers")
  const router = useRouter()
  const id = useId()
  const [saved, setSaved] = useState(() =>
    Object.fromEntries(
      initialSettings.map((setting) => [setting.countryCode, setting]),
    ),
  )
  const [country, setCountry] = useState(
    countryOptions.find((option) => option.value === initialCountryCode)
      ?.value ?? "",
  )
  const drafts = useRef<Record<string, MarkerDraft>>({})
  const submitting = useRef(false)
  const [pending, startTransition] = useTransition()
  const [result, setResult] = useState<"saved" | "error" | null>(null)
  const [touched, setTouched] = useState(false)
  const form = useForm<MarkerDraft>({
    defaultValues: markerDraft(country, saved[country]),
  })
  const draft = useWatch({ control: form.control }) as MarkerDraft
  const parsed = parseMarkerDraft(draft)
  const yellow = parseMarkerSeconds(draft.yellowSeconds)
  const red = parseMarkerSeconds(draft.redSeconds)
  const invalidOrder =
    typeof yellow === "number" &&
    typeof red === "number" &&
    !hasValidMarkerThresholdOrder(yellow, red)
  const dirty =
    Boolean(country) &&
    (!saved[country] ||
      JSON.stringify(draft) !==
        JSON.stringify(markerDraft(country, saved[country])))
  const invalidNumbers = markerColors.some(
    (color) => parseMarkerSeconds(draft[thresholdFields[color]]) === undefined,
  )

  function changeCountry(nextCountry: string) {
    if (country) {
      drafts.current[country] = { ...form.getValues(), countryCode: country }
    }
    setCountry(nextCountry)
    form.reset(
      drafts.current[nextCountry] ??
        markerDraft(nextCountry, saved[nextCountry]),
    )
    setTouched(false)
    setResult(null)
  }

  function discard() {
    delete drafts.current[country]
    form.reset(markerDraft(country, saved[country]))
    setResult(null)
    setTouched(false)
  }

  function submit() {
    const current = parseMarkerDraft(form.getValues())
    if (!(current.success && dirty) || submitting.current) {
      return
    }
    submitting.current = true
    setResult(null)
    startTransition(async () => {
      try {
        const response = await saveInactivityMarkerAction.bind(
          null,
          workspaceId,
        )(current.data)
        const accepted = inactivityMarkerSettingsSchema.safeParse(
          response?.data?.settings,
        )
        if (
          response?.serverError ||
          response?.validationErrors ||
          !accepted.success ||
          accepted.data.countryCode !== country
        ) {
          setResult("error")
          return
        }
        setSaved((previous) => ({ ...previous, [country]: accepted.data }))
        delete drafts.current[country]
        form.reset(markerDraft(country, accepted.data))
        setResult("saved")
        router.refresh()
      } catch {
        setResult("error")
      } finally {
        submitting.current = false
      }
    })
  }

  function duration(value: string) {
    const seconds = parseMarkerSeconds(value)
    return typeof seconds === "number"
      ? formatMarkerDuration(seconds)
      : t("notConfigured")
  }

  function range(color: MarkerColor) {
    return markerTimelineRange(
      color,
      draft,
      t("redMoreThan"),
      t("notConfigured"),
    )
  }

  return (
    <Form {...form}>
      <form
        aria-labelledby={`${id}-title`}
        className="space-y-4"
        onBlurCapture={() => setTouched(true)}
        onChange={() => setResult(null)}
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <Card className="gap-4 rounded-xl border-slate-200 py-0 shadow-xs">
          <fieldset className="contents" disabled={pending}>
            <legend className="sr-only">{t("title")}</legend>
            <CardHeader className="flex flex-wrap items-start justify-between gap-4 px-5 pt-5">
              <div>
                <CardTitle>
                  <h2 id={`${id}-title`}>{t("title")}</h2>
                </CardTitle>
                <p className="mt-0.5 text-slate-500 text-xs">
                  {t("description")}
                </p>
              </div>
              <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
                <SelectField
                  formItemClassName="w-full gap-1 sm:w-[265px] [&_label]:text-[11px] [&_label]:font-medium [&_label_span]:hidden [&_[data-slot=select-trigger]]:h-8 [&_[data-slot=select-trigger]]:rounded-md [&_[data-slot=select-trigger]]:px-3 [&_[data-slot=select-trigger]]:text-xs"
                  label={t("configure")}
                  name="mode"
                  options={Object.entries(modeKeys).map(([value, key]) => ({
                    value,
                    label: t(key),
                  }))}
                  required
                  triggerValueChange={() => setResult(null)}
                />
                <ComboboxField
                  className="h-8 w-full rounded-md px-3 text-xs sm:w-[150px]"
                  emptyText={t("noCountries")}
                  formItemClassName="w-full gap-1 sm:w-[150px] [&_label]:text-[11px] [&_label]:font-medium [&_label_span]:hidden"
                  label={t("country")}
                  name="countryCode"
                  options={countryOptions}
                  placeholder={t("chooseCountry")}
                  required
                  searchPlaceholder={t("searchCountry")}
                  triggerValueChange={changeCountry}
                />
              </div>
            </CardHeader>
            <CardContent className="space-y-4 px-5 pb-5">
              {!country && (
                <p className="text-muted-foreground text-sm">
                  {t("chooseCountry")}
                </p>
              )}
              {country && (
                <>
                  {!saved[country] && (
                    <p className="text-muted-foreground text-sm">
                      {t("noConfiguration")}
                    </p>
                  )}
                  <section
                    aria-label={t("timeline")}
                    className="rounded-lg border border-slate-100 bg-[#F8FAFC] p-4"
                  >
                    <p className="font-medium text-slate-700 text-xs">
                      {t("timelineTitle")}
                    </p>
                    <div
                      aria-hidden
                      className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-slate-200"
                    >
                      {markerColors.map((color) => (
                        <span
                          className={cn("min-w-0", colorBarStyles[color])}
                          key={color}
                          style={{ width: timelineSegmentWidths[color] }}
                        />
                      ))}
                    </div>
                    <ol className="mt-2 grid grid-cols-4 text-[10px]">
                      {markerColors.map((color) => (
                        <li className="min-w-0" key={color}>
                          <p
                            className={cn(
                              "font-semibold",
                              colorTextStyles[color],
                            )}
                          >
                            {t(colorKeys[color])}
                          </p>
                          <p className="text-slate-500 tabular-nums">
                            {range(color)}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </section>
                  <div className="space-y-2.5">
                    {markerColors.map((color) => (
                      <div
                        className={cn(
                          "flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200/80 px-4 py-3 transition-colors",
                          color === "red" &&
                            invalidOrder &&
                            "border-[#FCA5A5] bg-[#FFF5F5]",
                        )}
                        data-marker-color={color}
                        key={color}
                      >
                        <div className="w-24 shrink-0">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium text-xs",
                              colorPillStyles[color],
                            )}
                          >
                            <span
                              className={cn(
                                "size-2 rounded-full",
                                colorDotStyles[color],
                              )}
                            />
                            {t(colorKeys[color])}
                          </span>
                        </div>
                        <div className="min-w-[240px] flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-slate-700 text-xs">
                            <InputField
                              aria-describedby={
                                color === "red" && invalidOrder
                                  ? `${id}-red-error`
                                  : undefined
                              }
                              aria-invalid={color === "red" && invalidOrder}
                              className="h-7 w-16 rounded-md border border-slate-200 bg-white px-2 text-center font-medium text-slate-800 text-xs focus-visible:border-[#2F7D4C]"
                              formItemClassName="inline-flex w-auto flex-row items-center gap-2 space-y-0 [&_label]:text-xs [&_label]:font-normal [&_label_span]:hidden"
                              inputMode="numeric"
                              label={t(thresholdPromptKeys[color])}
                              max={Number.MAX_SAFE_INTEGER}
                              min={0}
                              name={thresholdFields[color]}
                              placeholder={t("notConfigured")}
                              required={draft.mode !== "none"}
                              step={1}
                              type="number"
                            />
                            <span>{t("secondsWithoutReply")}</span>
                          </div>
                          <p
                            className={cn(
                              "mt-1 text-[11px]",
                              color === "red" && invalidOrder
                                ? "font-medium text-red-600"
                                : "text-slate-400",
                            )}
                            id={
                              color === "red" && invalidOrder
                                ? `${id}-red-error`
                                : undefined
                            }
                          >
                            {color === "red" && invalidOrder
                              ? t("errors.inline", { yellow })
                              : t(statusDescriptionKeys[color])}
                          </p>
                        </div>
                        <figure
                          aria-label={t("previewLabel", {
                            color: t(colorKeys[color]),
                          })}
                          className={cn(
                            "m-0 flex w-full shrink-0 items-center gap-2.5 rounded-lg border border-slate-200/80 bg-[#F8FAFC] px-3 py-2 sm:w-[205px]",
                          )}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              "flex size-7 shrink-0 items-center justify-center rounded-full font-semibold text-[10px]",
                              previewAvatarStyles[color],
                            )}
                          >
                            Ma
                          </span>
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                aria-hidden
                                className={cn(
                                  "h-1.5 w-20 rounded-full",
                                  colorBarStyles[color],
                                )}
                              />
                              <span
                                className={cn(
                                  "flex shrink-0 items-center gap-1 font-medium text-[10px]",
                                  previewTextStyles[color],
                                )}
                              >
                                <span
                                  className={cn(
                                    "size-1.5 rounded-full",
                                    previewDotStyles[color],
                                  )}
                                />
                                {duration(draft[thresholdFields[color]])}
                              </span>
                            </div>
                            <span
                              aria-hidden
                              className="block h-1.5 w-14 rounded-full bg-slate-200"
                            />
                            <div className="flex items-center justify-between">
                              <span
                                aria-hidden
                                className="block h-1.5 w-8 rounded-full bg-slate-200"
                              />
                              <span className="flex shrink-0 items-center gap-1 text-[10px] text-slate-400">
                                <MessageSquareIcon
                                  aria-hidden
                                  className="size-2.5"
                                />
                                {previewCounts[color]}
                              </span>
                            </div>
                            <figcaption className="sr-only">
                              {t("previewConversation")}
                            </figcaption>
                          </div>
                        </figure>
                      </div>
                    ))}
                  </div>
                </>
              )}
              {touched && invalidNumbers && (
                <p className="text-destructive text-sm">
                  {t("errors.seconds")}
                </p>
              )}
              {invalidOrder && (
                <div
                  className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-red-800 text-sm dark:bg-red-950 dark:text-red-200"
                  role="alert"
                >
                  <AlertTriangleIcon aria-hidden className="size-4 shrink-0" />
                  {t("errors.alert", { red, yellow })}
                </div>
              )}
              {result === "error" && (
                <p className="text-destructive text-sm" role="alert">
                  {t("errors.saveFailed")}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <p
                  className={cn(
                    "text-sm",
                    invalidOrder ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {invalidOrder ? t("errors.correct") : t("countryScope")}
                </p>
                <div className="flex gap-2">
                  <Button
                    disabled={!dirty || pending}
                    onClick={discard}
                    type="button"
                    variant="outline"
                  >
                    {t("discard")}
                  </Button>
                  <Button
                    disabled={!(dirty && parsed.success) || pending}
                    type="submit"
                  >
                    {pending && (
                      <Loader2Icon
                        aria-hidden
                        className="size-4 animate-spin"
                      />
                    )}
                    {pending ? t("saving") : t("save")}
                  </Button>
                </div>
              </div>
            </CardContent>
          </fieldset>
        </Card>
        <p className="text-sm" role="status">
          {result === "saved" ? t("saved") : ""}
        </p>
      </form>
    </Form>
  )
}
