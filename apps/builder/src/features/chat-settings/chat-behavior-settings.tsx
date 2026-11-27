import { ChatBehaviorSwitch } from "./chat-behavior-switch"
import { getChatSettings } from "./queries/settings"

export async function ChatBehaviorSetting({
  workspaceId,
  field,
}: {
  workspaceId: string
  field: "prioritizeFewerQueues" | "assignReplyToAgent" | "readOnlyOnReply"
}) {
  const settings = await getChatSettings({ workspaceId })
  return (
    <ChatBehaviorSwitch
      field={field}
      initialEnabled={settings[field]}
      key={workspaceId}
      workspaceId={workspaceId}
    />
  )
}
