"use client"

import { useTranslations } from "next-intl"
import {
  createConversationTypeAction,
  deleteConversationTypeAction,
  deleteConversationTypesAction,
  updateConversationTypeAction,
} from "./actions"
import type { ConversationTypeActionResult } from "./actions/mutation-result"
import {
  ConversationTypes,
  type ConversationTypesProps,
  type TypeMutationResult,
} from "./conversation-types"

const errorKeys = {
  invalid: "errors.invalid",
  duplicate: "errors.duplicate",
  missing: "errors.missing",
  queue: "errors.queue",
  inUse: "errors.inUse",
} as const

export function ConversationTypesClient({
  workspaceId,
  ...props
}: Pick<ConversationTypesProps, "types" | "queues"> & {
  workspaceId: string
}) {
  const t = useTranslations("conversationTypes")
  const result = (
    response: { data?: ConversationTypeActionResult } | undefined,
  ): TypeMutationResult =>
    response?.data?.ok
      ? { ok: true }
      : {
          ok: false,
          message:
            response?.data && !response.data.ok
              ? t(errorKeys[response.data.error])
              : t("operationError"),
        }

  return (
    <ConversationTypes
      {...props}
      onCreate={async (data) =>
        result(await createConversationTypeAction(workspaceId, data))
      }
      onDelete={async (id) =>
        result(await deleteConversationTypeAction(workspaceId, { id }))
      }
      onDeleteMany={async (ids) =>
        result(await deleteConversationTypesAction(workspaceId, { ids }))
      }
      onUpdate={async (id, settings) =>
        result(
          await updateConversationTypeAction(workspaceId, { id, settings }),
        )
      }
    />
  )
}
