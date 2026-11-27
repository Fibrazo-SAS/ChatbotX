import { InactivityMarkers } from "./inactivity-markers"
import { listInactivityMarkers } from "./queries"

/** Standalone server boundary; the chat settings page decides where to render it. */
export async function InactivityMarkerSettings({
  workspaceId,
  initialCountryCode,
}: {
  workspaceId: string
  initialCountryCode?: string | null
}) {
  const settings = await listInactivityMarkers({ workspaceId })
  return (
    <InactivityMarkers
      initialCountryCode={initialCountryCode}
      initialSettings={settings}
      key={workspaceId}
      workspaceId={workspaceId}
    />
  )
}
