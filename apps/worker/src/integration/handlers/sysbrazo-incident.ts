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
const CONTEXT_PAGE_SIZE = 500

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
  const refreshErrors: unknown[] = []

  const recordChange = (context: Context) => {
    const entry = appliedByWorkspace.get(context.workspaceId) ?? {
      contactIds: new Set<string>(),
      conversationIds: new Set<string>(),
    }
    entry.contactIds.add(context.contactId)
    entry.conversationIds.add(context.conversationId)
    appliedByWorkspace.set(context.workspaceId, entry)
  }

  // Conversations of the same client in the same workspace share a snapshot.
  const snapshots = new Map<
    string,
    ReturnType<typeof sysbrazoClientLookupService.getTicketSnapshot>
  >()

  const loadSnapshot = (context: Context) => {
    const key = JSON.stringify([
      context.workspaceId,
      context.sysbrazoClientId,
      context.documentId,
    ])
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
    let afterId: string | undefined
    while (true) {
      const page =
        await sysbrazoClientMultimediaService.listActiveContextsByClientIds({
          sysbrazoClientIds: [sysbrazoClientId],
          ...(afterId && { afterId }),
          limit: CONTEXT_PAGE_SIZE,
        })
      contexts.push(...page)
      if (page.length < CONTEXT_PAGE_SIZE) {
        break
      }
      const lastId = page.at(-1)?.id
      if (!lastId || lastId === afterId) {
        throw new Error("Sysbrazo context pagination did not advance")
      }
      afterId = lastId
    }
  }

  for (let start = 0; start < contexts.length; start += SNAPSHOT_CONCURRENCY) {
    const batch = contexts.slice(start, start + SNAPSHOT_CONCURRENCY)

    await Promise.all(
      batch.map(async (context) => {
        let snapshot: Awaited<ReturnType<typeof loadSnapshot>>
        try {
          snapshot = await loadSnapshot(context)
        } catch (error: unknown) {
          refreshErrors.push(error)
          logger.warn(
            {
              err: error,
              conversationId: context.conversationId,
              source: data.source,
            },
            "Failed to refresh Sysbrazo incident snapshot",
          )
          try {
            const changed =
              await sysbrazoClientMultimediaService.invalidateTicketSnapshot({
                workspaceId: context.workspaceId,
                conversationId: context.conversationId,
                identityVersion: context.identityVersion,
              })
            if (changed) {
              recordChange(context)
            }
          } catch (invalidationError: unknown) {
            logger.warn(
              {
                err: invalidationError,
                conversationId: context.conversationId,
                source: data.source,
              },
              "Failed to invalidate Sysbrazo incident snapshot",
            )
            refreshErrors.push(invalidationError)
          }
          return
        }

        try {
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

          recordChange(context)
        } catch (error: unknown) {
          refreshErrors.push(error)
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

  if (refreshErrors.length > 0) {
    throw new AggregateError(
      refreshErrors,
      "Failed to refresh Sysbrazo incident snapshots",
    )
  }
}
