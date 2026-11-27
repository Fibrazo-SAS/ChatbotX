"use client"

import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { startTransition } from "react"
import {
  createAttentionQueueAction,
  deleteAttentionQueueAction,
  updateAttentionQueueAction,
} from "@/features/attention-queues/actions"
import {
  type AttentionQueue,
  AttentionQueues,
  type QueueMutationResult,
  type QueueOption,
} from "./attention-queues"

type MutationResponse = {
  data?: { id: string }
  serverError?: string
  validationErrors?: unknown
}

export function AttentionQueuesSettings({
  workspaceId,
  queues,
  tags,
  generalWaitingCount,
}: {
  workspaceId: string
  queues: AttentionQueue[]
  tags: QueueOption[]
  generalWaitingCount?: number
}) {
  const router = useRouter()
  const t = useTranslations("attentionQueues")
  const createQueue = createAttentionQueueAction.bind(null, workspaceId)
  const updateQueue = updateAttentionQueueAction.bind(null, workspaceId)
  const deleteQueue = deleteAttentionQueueAction.bind(null, workspaceId)

  const mutate = async (
    action: () => Promise<MutationResponse | undefined>,
  ): Promise<QueueMutationResult> => {
    let result: MutationResponse | undefined
    try {
      result = await action()
    } catch {
      return { ok: false, message: t("operationError") }
    }
    if (result?.validationErrors) {
      return { ok: false, message: t("invalid") }
    }
    if (result?.serverError) {
      return { ok: false, message: result.serverError }
    }
    if (!result?.data?.id) {
      return { ok: false, message: t("operationError") }
    }
    startTransition(() => router.refresh())
    return { ok: true }
  }

  return (
    <AttentionQueues
      generalWaitingCount={generalWaitingCount}
      onCreate={(data) => mutate(() => createQueue(data))}
      onDelete={(id) => mutate(() => deleteQueue({ id }))}
      onUpdate={(id, settings) => mutate(() => updateQueue({ id, settings }))}
      queues={queues}
      tags={tags}
    />
  )
}
