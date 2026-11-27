import { getIdFromParams } from "@chatbotx.io/utils"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { listAttentionQueues } from "@/features/attention-queues/queries"
import { countGeneralWaiting } from "@/features/attention-queues/queries/general"
import { listAttentionQueueTagOptions } from "@/features/attention-queues/queries/tags"
import { AttentionQueuesSettings } from "@/features/chat-settings/attention-queues-settings"
import { ChatBehaviorSetting } from "@/features/chat-settings/chat-behavior-settings"
import {
  ChatTimeFormatInfo,
  ChatWaitingTimeInfo,
} from "@/features/chat-settings/chat-settings-info"
import { ConversationTypesSection } from "@/features/conversation-types/conversation-types-section"
import { InactivityMarkerSettings } from "@/features/inactivity-markers/inactivity-marker-settings"

export default async function ChatSettingsPage(props: {
  params: Promise<{ workspaceId: string }>
}) {
  const workspaceId = getIdFromParams(await props.params, "workspaceId")
  if (!workspaceId) {
    notFound()
  }

  const [queues, tags, generalWaitingCount, t] = await Promise.all([
    listAttentionQueues({ workspaceId }),
    listAttentionQueueTagOptions({ workspaceId }),
    countGeneralWaiting({ workspaceId }),
    getTranslations("chatSettings"),
  ])

  return (
    <div className="space-y-4">
      <h1 className="font-semibold text-xl tracking-tight">{t("title")}</h1>
      <AttentionQueuesSettings
        generalWaitingCount={generalWaitingCount}
        queues={queues}
        tags={tags}
        workspaceId={workspaceId}
      />
      <ChatBehaviorSetting
        field="prioritizeFewerQueues"
        workspaceId={workspaceId}
      />
      <ConversationTypesSection workspaceId={workspaceId} />
      <ChatBehaviorSetting
        field="assignReplyToAgent"
        workspaceId={workspaceId}
      />
      {await ChatWaitingTimeInfo()}
      <InactivityMarkerSettings workspaceId={workspaceId} />
      {await ChatTimeFormatInfo()}
      <ChatBehaviorSetting field="readOnlyOnReply" workspaceId={workspaceId} />
    </div>
  )
}
