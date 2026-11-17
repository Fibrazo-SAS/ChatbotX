/**
 * Local capacity probe for the Sysbrazo context lookups used by incident
 * webhooks.
 *
 * Everything runs inside one transaction that is rolled back, so the database
 * is left untouched. Run it with:
 *
 *   pnpm --filter @chatbotx.io/database exec tsx scripts/bench-sysbrazo-context.ts
 *
 * Optional: BENCH_CONTEXTS=20000 to change the seeded volume.
 */

import {
  conversationModel,
  conversationSysbrazoClientContextModel,
  workspaceModel,
} from "@chatbotx.io/database/schema"
import { createId } from "@chatbotx.io/utils"
import { sql } from "drizzle-orm"
import { db } from "../src/client"

const ROLLBACK = Symbol("rollback")

const CONTEXTS = Number(process.env.BENCH_CONTEXTS ?? 20_000)
const BATCH = 1000
const CLIENT_BATCH = 500

const now = new Date()
const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000)

const elapsed = async <T>(label: string, fn: () => Promise<T>) => {
  const startedAt = performance.now()
  const result = await fn()
  const ms = performance.now() - startedAt
  console.log(`${label}: ${ms.toFixed(1)} ms`)
  return result
}

const run = async () => {
  const [workspace] = await db
    .select({ id: workspaceModel.id })
    .from(workspaceModel)
    .limit(1)
  if (!workspace) {
    throw new Error("No workspace found; create one before benchmarking")
  }

  const [contact] = await db
    .execute<{ id: string }>(
      sql`select id from "Contact" where "workspaceId" = ${workspace.id} limit 1`,
    )
    .then((result) => result.rows)

  if (!contact?.id) {
    throw new Error("No contact found in that workspace")
  }

  console.log(
    `workspace=${workspace.id} contact=${contact.id} contexts=${CONTEXTS}\n`,
  )

  try {
    await db.transaction(async (tx) => {
      const conversationIds: string[] = []
      const clientIds: string[] = []

      await elapsed(`seed ${CONTEXTS} conversations + contexts`, async () => {
        for (let start = 0; start < CONTEXTS; start += BATCH) {
          const size = Math.min(BATCH, CONTEXTS - start)
          const rows = Array.from({ length: size }, (_, index) => {
            const id = createId()
            conversationIds.push(id)
            clientIds.push(`bench-${start + index}`)
            return { id }
          })

          await tx.insert(conversationModel).values(
            rows.map((row) => ({
              id: row.id,
              workspaceId: workspace.id,
              contactId: contact.id,
              sourceId: `bench-${row.id}`,
            })),
          )

          await tx.insert(conversationSysbrazoClientContextModel).values(
            rows.map((row, index) => ({
              workspaceId: workspace.id,
              conversationId: row.id,
              documentId: `doc-${row.id}`,
              sysbrazoClientId: clientIds[start + index],
              activatedAt: now,
              expiresAt,
            })),
          )
        }
      })

      const sample = clientIds.slice(0, CLIENT_BATCH)

      const lookup = async () =>
        await tx
          .select({ id: conversationSysbrazoClientContextModel.id })
          .from(conversationSysbrazoClientContextModel)
          .where(
            sql`${conversationSysbrazoClientContextModel.sysbrazoClientId} in ${sample} and ${conversationSysbrazoClientContextModel.expiresAt} > ${now}`,
          )

      await elapsed(`lookup ${CLIENT_BATCH} clients (with indexes)`, lookup)

      const plan = await tx.execute<{ "QUERY PLAN": string }>(
        sql`explain (analyze, costs off, timing off) select id from "ConversationSysbrazoClientContext" where "sysbrazoClientId" in ${sample} and "expiresAt" > ${now}`,
      )
      console.log("\nplan (indexed):")
      for (const row of plan.rows) {
        console.log(`  ${row["QUERY PLAN"]}`)
      }

      await tx.execute(sql`set local enable_indexscan = off`)
      await tx.execute(sql`set local enable_bitmapscan = off`)
      await elapsed(`lookup ${CLIENT_BATCH} clients (seq scan forced)`, lookup)
      await tx.execute(sql`set local enable_indexscan = on`)
      await tx.execute(sql`set local enable_bitmapscan = on`)

      await elapsed("apply snapshot update x100 (same row)", async () => {
        for (let index = 0; index < 100; index += 1) {
          await tx
            .update(conversationSysbrazoClientContextModel)
            .set({
              hasOpenTicket: true,
              hasMassiveIncident: true,
              openTicketCount: 1,
              ticketStatusVerified: true,
              ticketStatusCheckedAt: now,
              updatedAt: now,
            })
            .where(
              sql`${conversationSysbrazoClientContextModel.workspaceId} = ${workspace.id} and ${conversationSysbrazoClientContextModel.conversationId} = ${conversationIds[0]} and ${conversationSysbrazoClientContextModel.identityVersion} is not null`,
            )
        }
      })

      throw ROLLBACK
    })
  } catch (error) {
    if (error !== ROLLBACK) {
      throw error
    }
  }

  console.log("\nrolled back; no rows persisted")
}

await run()
process.exit(0)
