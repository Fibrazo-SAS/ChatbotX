"use client"

import {
  type ConversationTypeQueueMode,
  createConversationTypeSchema,
} from "@chatbotx.io/database/partials"
import { InputField } from "@chatbotx.io/ui/components/form/input-field"
import { SelectField } from "@chatbotx.io/ui/components/form/select-field"
import { Button } from "@chatbotx.io/ui/components/ui/button"
import { Checkbox } from "@chatbotx.io/ui/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chatbotx.io/ui/components/ui/dialog"
import { Form, FormField } from "@chatbotx.io/ui/components/ui/form"
import { Label } from "@chatbotx.io/ui/components/ui/label"
import { useTranslations } from "next-intl"
import { useId, useState, useTransition } from "react"
import { useForm, useWatch } from "react-hook-form"
import type {
  ConversationTypeRow,
  ConversationTypesProps,
} from "./conversation-types"

type TypeFormValues = {
  typeId: string
  name: string
  segment: "none" | "residentialCustomers" | "businesses"
  queueMode: ConversationTypeQueueMode
  queueIds: string[]
}

export function ConversationTypeDialog({
  type,
  queues,
  onCreate,
  onUpdate,
  onClose,
}: Pick<ConversationTypesProps, "queues" | "onCreate" | "onUpdate"> & {
  type?: ConversationTypeRow
  onClose: () => void
}) {
  const t = useTranslations("conversationTypes")
  const common = useTranslations()
  const queueIdPrefix = useId()
  const [error, setError] = useState("")
  const [pending, startTransition] = useTransition()
  const form = useForm<TypeFormValues>({
    defaultValues: {
      typeId: type?.typeId ?? "",
      name: type?.name ?? "",
      segment: type?.segment ?? "none",
      queueMode: type?.queueMode ?? "all",
      queueIds: type?.queueIds ?? [],
    },
  })
  const queueMode = useWatch({ control: form.control, name: "queueMode" })
  const submit = form.handleSubmit((values) => {
    if (pending) {
      return
    }
    setError("")
    const parsed = createConversationTypeSchema.safeParse({
      typeId: type?.typeId ?? values.typeId,
      settings: {
        name: values.name,
        segment: values.segment,
        condition: null,
        queueMode: values.queueMode,
        queueIds: values.queueMode === "all" ? [] : values.queueIds,
      },
    })
    if (!parsed.success) {
      setError(t("errors.invalid"))
      return
    }
    startTransition(async () => {
      try {
        const result = type
          ? await onUpdate(type.id, parsed.data.settings)
          : await onCreate(parsed.data)
        if (result.ok) {
          onClose()
        } else {
          setError(result.message || t("operationError"))
        }
      } catch {
        setError(t("operationError"))
      }
    })
  })

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!(open || pending)) {
          onClose()
        }
      }}
      open
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-lg"
        showCloseButton={false}
      >
        <DialogHeader>
          <DialogTitle>{type ? t("editTitle") : t("createTitle")}</DialogTitle>
          <DialogDescription>{t("dialogDescription")}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form className="space-y-4" onSubmit={submit}>
            <fieldset className="space-y-4" disabled={pending}>
              <InputField
                autoFocus={!type}
                description={t("idHelp")}
                disabled={!!type}
                label={t("id")}
                name="typeId"
                required
              />
              <InputField
                autoFocus={!!type}
                label={common("fields.name.label")}
                name="name"
                required
              />
              <SelectField
                description={t("segmentNotEvaluated")}
                label={t("segment")}
                name="segment"
                options={[
                  { value: "none", label: t("none") },
                  {
                    value: "residentialCustomers",
                    label: t("segments.residentialCustomers"),
                  },
                  {
                    value: "businesses",
                    label: t("segments.businesses"),
                  },
                ]}
              />
              <SelectField
                label={t("queues")}
                name="queueMode"
                options={[
                  { value: "all", label: t("all") },
                  { value: "specific", label: t("specific") },
                ]}
              />
              {queueMode === "specific" && (
                <FormField
                  control={form.control}
                  name="queueIds"
                  render={({ field }) => (
                    <fieldset
                      aria-describedby={`${queueIdPrefix}-help`}
                      className="space-y-2"
                    >
                      <legend className="font-medium text-sm">
                        {t("allowedQueues")}
                      </legend>
                      <p
                        className="text-muted-foreground text-xs"
                        id={`${queueIdPrefix}-help`}
                      >
                        {t("queuesHelp")}
                      </p>
                      <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border p-3">
                        {queues.length === 0 && (
                          <p className="text-muted-foreground text-sm">
                            {t("noQueueOptions")}
                          </p>
                        )}
                        {queues.map((queue) => (
                          <div
                            className="flex items-center gap-3"
                            key={queue.id}
                          >
                            <Checkbox
                              checked={field.value.includes(queue.id)}
                              id={`${queueIdPrefix}-${queue.id}`}
                              onCheckedChange={(checked) =>
                                field.onChange(
                                  checked
                                    ? [...new Set([...field.value, queue.id])]
                                    : field.value.filter(
                                        (id) => id !== queue.id,
                                      ),
                                )
                              }
                            />
                            <Label htmlFor={`${queueIdPrefix}-${queue.id}`}>
                              {queue.name} ({queue.queueId})
                            </Label>
                          </div>
                        ))}
                      </div>
                    </fieldset>
                  )}
                />
              )}
            </fieldset>
            {error && <p role="alert">{error}</p>}
            <DialogFooter>
              <Button
                disabled={pending}
                onClick={onClose}
                type="button"
                variant="outline"
              >
                {common("actions.cancel")}
              </Button>
              <Button disabled={pending} type="submit">
                {type ? common("actions.save") : common("actions.create")}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
