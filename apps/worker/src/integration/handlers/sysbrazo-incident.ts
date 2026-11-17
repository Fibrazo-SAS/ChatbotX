import {
  broadcastToWorkspaceParty,
  sysbrazoClientLookupService,
  sysbrazoClientMultimediaService,
} from "@chatbotx.io/business"
import { RealtimeEventType } from "@chatbotx.io/partysocket-config"
import type { IntegrationJobSysbrazoIncidentRefresh } from "@chatbotx.io/worker-config"
import { logger } from "../../lib/logger"

/**
 * Parallel Sysbrazo reads per batch. Each affected conversation costs one
 * external call, so a mass incident with hundreds of open conversations would
 * otherwise run for minutes in series and miss the 60-second objective.
 */
const SNAPSHOT_CONCURRENCY = 10

type Context = Awaited<
  ReturnType<
    typeof sysbrazoClientMultimediaService.listActiveContextsByClientIds
  >
>[number]

/**
 * Re-reads the ticket/incident snapshot for the ChatbotX conversations that
 * currently show an affected Sysbrazo client.
 *
 * The webhook only tells us which customers changed; the authoritative state is
 * still Sysbrazo's. Resolving one incident must not clear a client that is hit
 * by another, so every event triggers a refresh instead of a blind write.
 */
export const refreshSysbrazoIncident = async (
  data: IntegrationJobSysbrazoIncidentRefresh["data"],
): Promise<void> => {
  const sysbrazoClientIds = [...new Set(data.sysbrazoClientIds)]
  const appliedByWorkspace = new Map<
    string,
    { contactIds: Set<string>; conversationIds: Set<string> }
  >()

  // Two conversations of the same client share the same snapshot; one call
  // covers both.
  const snapshots = new Map<
    string,
    ReturnType<typeof sysbrazoClientLookupService.getTicketSnapshot>
  >()

  const loadSnapshot = (context: Context) => {
    const key = `${context.sysbrazoClientId}:${context.documentId}`
    const cached = snapshots.get(key)
    if (cached) {
      return cached
    }

    const pending = sysbrazoClientLookupService.getTicketSnapshot({
      workspaceId: context.workspaceId,
      documentId: context.documentId,
      sysbrazoClientId: context.sysbrazoClientId,
    })
    snapshots.set(key, pending)
    return pending
  }

  const contexts: Context[] = []
  for (const sysbrazoClientId of sysbrazoClientIds) {
    contexts.push(
      ...(await sysbrazoClientMultimediaService.listActiveContextsByClientIds({
        sysbrazoClientIds: [sysbrazoClientId],
      })),
    )
  }

  for (let start = 0; start < contexts.length; start += SNAPSHOT_CONCURRENCY) {
    const batch = contexts.slice(start, start + SNAPSHOT_CONCURRENCY)

    await Promise.all(
      batch.map(async (context) => {
        try {
          const snapshot = await loadSnapshot(context)
          const applied =
            await sysbrazoClientMultimediaService.applyTicketSnapshot({
              workspaceId: context.workspaceId,
              conversationId: context.conversationId,
              identityVersion: context.identityVersion,
              snapshot,
            })
          if (!applied) {
            return
          }

          const entry = appliedByWorkspace.get(context.workspaceId) ?? {
            contactIds: new Set<string>(),
            conversationIds: new Set<string>(),
          }
          entry.contactIds.add(context.contactId)
          entry.conversationIds.add(context.conversationId)
          appliedByWorkspace.set(context.workspaceId, entry)
        } catch (error: unknown) {
          // A provider failure must not be stored as "no open tickets".
          logger.warn(
            {
              err: error,
              conversationId: context.conversationId,
              source: data.source,
            },
            "Failed to refresh Sysbrazo incident snapshot",
          )
        }
      }),
    )
  }

  for (const [workspaceId, entry] of appliedByWorkspace) {
    await broadcastToWorkspaceParty(workspaceId, {
      eventType: RealtimeEventType.sysbrazoTicketStatusChanged,
      data: {
        contactIds: [...entry.contactIds],
        conversationIds: [...entry.conversationIds],
      },
    }).catch((error: unknown) => {
      logger.warn(
        { err: error, workspaceId, source: data.source },
        "Failed to broadcast Sysbrazo incident refresh",
      )
    })
  }
}
