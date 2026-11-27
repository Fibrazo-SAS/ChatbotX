"use server"

import {
  conversationTypeService,
  isWorkspaceScheduledForDeletion,
} from "@chatbotx.io/business"
import { ChatbotXException } from "@chatbotx.io/business/errors"
import { assertWorkspaceSuperAdmin } from "@/lib/auth/assert-workspace-super-admin"
import {
  workspaceActionClient,
  workspaceActionClientAllowExpired,
} from "@/lib/safe-action"
import {
  conversationTypeWorkspaceParams,
  createConversationTypeRequest,
  deleteConversationTypeRequest,
  deleteConversationTypesRequest,
  updateConversationTypeRequest,
} from "../schema/action"
import { completeConversationTypeMutation } from "./mutation-result"

export const createConversationTypeAction = workspaceActionClient
  .bindArgsSchemas(conversationTypeWorkspaceParams)
  .inputSchema(createConversationTypeRequest)
  .action(async ({ bindArgsParsedInputs: [workspaceId], parsedInput }) => {
    await assertWorkspaceSuperAdmin(workspaceId)
    return completeConversationTypeMutation(workspaceId, () =>
      conversationTypeService.create({ workspaceId, data: parsedInput }),
    )
  })

export const updateConversationTypeAction = workspaceActionClient
  .bindArgsSchemas(conversationTypeWorkspaceParams)
  .inputSchema(updateConversationTypeRequest)
  .action(async ({ bindArgsParsedInputs: [workspaceId], parsedInput }) => {
    await assertWorkspaceSuperAdmin(workspaceId)
    return completeConversationTypeMutation(workspaceId, () =>
      conversationTypeService.update({ workspaceId, ...parsedInput }),
    )
  })

export const deleteConversationTypeAction = workspaceActionClientAllowExpired
  .bindArgsSchemas(conversationTypeWorkspaceParams)
  .inputSchema(deleteConversationTypeRequest)
  .action(async ({ bindArgsParsedInputs: [workspaceId], parsedInput, ctx }) => {
    await assertWorkspaceSuperAdmin(workspaceId)
    if (isWorkspaceScheduledForDeletion(ctx.workspace)) {
      throw new ChatbotXException(
        "Workspace deletion scheduled",
        "workspaceScheduledDeletion",
        403,
      )
    }
    return completeConversationTypeMutation(workspaceId, () =>
      conversationTypeService.deleteMany({
        workspaceId,
        ids: [parsedInput.id],
      }),
    )
  })

export const deleteConversationTypesAction = workspaceActionClientAllowExpired
  .bindArgsSchemas(conversationTypeWorkspaceParams)
  .inputSchema(deleteConversationTypesRequest)
  .action(async ({ bindArgsParsedInputs: [workspaceId], parsedInput, ctx }) => {
    await assertWorkspaceSuperAdmin(workspaceId)
    if (isWorkspaceScheduledForDeletion(ctx.workspace)) {
      throw new ChatbotXException(
        "Workspace deletion scheduled",
        "workspaceScheduledDeletion",
        403,
      )
    }
    return completeConversationTypeMutation(workspaceId, () =>
      conversationTypeService.deleteMany({
        workspaceId,
        ids: parsedInput.ids,
      }),
    )
  })
