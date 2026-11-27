import { type DatabaseClient, db } from "@chatbotx.io/database/client"
import { chatSettingsModel } from "@chatbotx.io/database/schema"
import { BaseService } from "../base.service"

export type ChatSettings = {
  assignReplyToAgent: boolean
  prioritizeFewerQueues: boolean
  readOnlyOnReply: boolean
}

export const chatSettingFields = [
  "assignReplyToAgent",
  "prioritizeFewerQueues",
  "readOnlyOnReply",
] as const
export type ChatSettingField = (typeof chatSettingFields)[number]

const DEFAULTS: ChatSettings = {
  assignReplyToAgent: false,
  prioritizeFewerQueues: false,
  readOnlyOnReply: false,
}

const selection = {
  assignReplyToAgent: chatSettingsModel.assignReplyToAgent,
  prioritizeFewerQueues: chatSettingsModel.prioritizeFewerQueues,
  readOnlyOnReply: chatSettingsModel.readOnlyOnReply,
}

class ChatSettingsService extends BaseService {
  async get({
    workspaceId,
    tx = db,
  }: {
    workspaceId: string
    tx?: DatabaseClient
  }): Promise<ChatSettings> {
    const settings = await tx.query.chatSettingsModel.findFirst({
      where: { workspaceId },
      columns: {
        assignReplyToAgent: true,
        prioritizeFewerQueues: true,
        readOnlyOnReply: true,
      },
    })
    return settings ?? DEFAULTS
  }

  async setField({
    workspaceId,
    field,
    enabled,
    tx = db,
  }: {
    workspaceId: string
    field: ChatSettingField
    enabled: boolean
    tx?: DatabaseClient
  }): Promise<ChatSettings> {
    const [saved] = await tx
      .insert(chatSettingsModel)
      .values({ workspaceId, [field]: enabled })
      .onConflictDoUpdate({
        target: [chatSettingsModel.workspaceId],
        set: { [field]: enabled },
      })
      .returning(selection)
    if (!saved) {
      throw new Error("Chat settings were not persisted")
    }
    return saved
  }
}

export const chatSettingsService = new ChatSettingsService()
