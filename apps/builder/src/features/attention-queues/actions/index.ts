"use server"

import {
  attentionQueueService,
  isWorkspaceScheduledForDeletion,
} from "@chatbotx.io/business"
import { ChatbotXException } from "@chatbotx.io/business/errors"
import { getTranslations } from "next-intl/server"
import { assertWorkspaceSuperAdmin } from "@/lib/auth/assert-workspace-super-admin"
import {
  workspaceActionClient,
  workspaceActionClientAllowExpired,
} from "@/lib/safe-action"
import {
  attentionQueueWorkspaceParams,
  createAttentionQueueRequest,
  deleteAttentionQueueRequest,
  linkAttentionQueueRequest,
  updateAttentionQueueRequest,
} from "../schema/action"

export const createAttentionQueueAction = workspaceActionClient
  .bindArgsSchemas(attentionQueueWorkspaceParams)
  .inputSchema(createAttentionQueueRequest)
  .action(async ({ bindArgsParsedInputs: [workspaceId], parsedInput }) => {
    await assertWorkspaceSuperAdmin(workspaceId)
    const queue = await attentionQueueService.createWithNewTeam({
      workspaceId,
      data: parsedInput,
    })
    return { id: queue.id }
  })

export const linkAttentionQueueAction = workspaceActionClient
  .bindArgsSchemas(attentionQueueWorkspaceParams)
  .inputSchema(linkAttentionQueueRequest)
  .action(async ({ bindArgsParsedInputs: [workspaceId], parsedInput }) => {
    await assertWorkspaceSuperAdmin(workspaceId)
    const queue = await attentionQueueService.create({
      workspaceId,
      data: parsedInput,
    })
    return { id: queue.id }
  })

export const updateAttentionQueueAction = workspaceActionClient
  .bindArgsSchemas(attentionQueueWorkspaceParams)
  .inputSchema(updateAttentionQueueRequest)
  .action(async ({ bindArgsParsedInputs: [workspaceId], parsedInput }) => {
    await assertWorkspaceSuperAdmin(workspaceId)
    const queue = await attentionQueueService.update({
      workspaceId,
      id: parsedInput.id,
      settings: parsedInput.settings,
    })
    return { id: queue.id }
  })

export const deleteAttentionQueueAction = workspaceActionClientAllowExpired
  .bindArgsSchemas(attentionQueueWorkspaceParams)
  .inputSchema(deleteAttentionQueueRequest)
  .action(async ({ bindArgsParsedInputs: [workspaceId], parsedInput, ctx }) => {
    await assertWorkspaceSuperAdmin(workspaceId)
    if (isWorkspaceScheduledForDeletion(ctx.workspace)) {
      throw new ChatbotXException(
        "Workspace deletion scheduled",
        "workspaceScheduledDeletion",
        403,
      )
    }
    try {
      await attentionQueueService.delete({ workspaceId, id: parsedInput.id })
    } catch (error) {
      if (error instanceof ChatbotXException && error.code === "queueInUse") {
        const t = await getTranslations("attentionQueues")
        throw new ChatbotXException(t("queueInUse"), error.code, 409)
      }
      throw error
    }
    return { id: parsedInput.id }
  })
