# Context: Sysbrazo conversation context and realtime indicators

## Summary

Delivered the conversation-scoped Sysbrazo identity and the incident webhook path. The inbox no longer resolves support data from a contact-global `document_id`, and ticket/mass-incident indicators now update from Sysbrazo events instead of per-conversation polling.

Remaining work: Sysbrazo Redmine coverage, a transactional outbox, and the full build.

## What was implemented

### Identity per conversation

- `ConversationSysbrazoClientContext` gained `identityVersion` (UUID, rotated on every confirmed activation, untouched by the 24-hour renewal).
- New table `ConversationSysbrazoIdentificationIntent` orders concurrent identifications per conversation. A reservation clears the previous context, so a lookup that finds nothing hides the earlier customer instead of leaving them active.
- `reserveIdentification` / `completeIdentification` run under a per-conversation Redis lock (`sysbrazo-client-identity:<workspace>:<conversation>`), shared with panel writes, so no context change lands between a re-check and a mutation. The lock is never held during external HTTP.
- A completed intent is consumed by rotating its token, so replaying a finished lookup cannot reactivate or refresh an old identity.
- Renewal happens only for a newly persisted contact message (`isNewMessage && messageType === "incoming"`); outgoing, duplicate and historical messages do not extend the window, and expired contexts are never revived.

### Support reads and writes

- Tickets, notes, auto-diagnostics, contact-validation resend, ONU and multimedia resolve the client from the active conversation context. Every call carries `expectedIdentityVersion` and fails with a conflict when the identity the advisor saw is no longer current.
- `lookupSysbrazoClientByDocumentAuthenticatedAPI` remains a read-only lookup available to any advisor with access to the conversation; email and phones are masked without the `emailAndPhone` permission.
- `confirmSysbrazoClientByDocumentAuthenticatedAPI` performs the real identification: reserve, look up, snapshot tickets, complete. The panel uses it and reloads the card on success.
- Multimedia delete/restore/permanent-delete re-validate the identity inside the identity lock and the association lock. The composer draft staged from a client is cleared when the block unmounts for a new identity.

### Incident webhooks

- Sysbrazo publishes `client.incident.detected` and `client.incident.resolved` with batches of up to 500 Sysbrazo client ids, from Odoo massive-incident events and from Krill alarm created/updated/resolved events. Informative Krill alarms are ignored.
- `client.tickets.changed` covers ticket transitions outside mass incidents: the Redmine sync publishes `opened`/`closed` batches for clients whose ticket changed state in that run.
- ChatbotX receives them at `/api/internal/sysbrazo/incidents`, authenticated with a bearer token (`SYSBRAZO_INCIDENT_WEBHOOK_TOKEN`) compared in constant time.
- Jobs (`sysbrazoIncidentRefresh` on the integration queue) re-read the authoritative snapshot from Sysbrazo per affected conversation and write only when the identity version still matches and the context has not expired. A provider failure is never stored as "no open tickets".
- The result is broadcast as `sysbrazoTicketStatusChanged`; the inbox patches loaded rows, refreshes the open panel and recalculates counters. When a ticket filter is active, rows that stop matching leave the list.

## Files changed

### ChatbotX

- `packages/database/src/schema/sysbrazo-client-multimedia.ts`, `packages/database/src/relations/sysbrazo-client-multimedia.ts`, `packages/database/src/types.ts`
- `packages/database/drizzle/20261116141331_sysbrazo_identity_intent/` (applied locally)
- `packages/business/src/sysbrazo-client-multimedia/service.ts`
- `apps/worker/src/integration/handlers/contact.ts`, `tool-handler.ts`, `sysbrazo-incident.ts`, `apps/worker/src/integration/worker.ts`
- `packages/worker-config/src/queues/integration/index.ts`
- `packages/partysocket-config/src/schemas.ts`
- `apps/builder/src/app/api/internal/sysbrazo/incidents/route.ts`
- `apps/builder/src/features/contacts/api/private.ts`, `permissions.ts`, `queries/sysbrazo-support.query.ts`, `queries/get-sysbrazo-client.query.ts`, `schema/sysbrazo-client.ts`, `sysbrazo-panel/*`
- `apps/builder/src/features/chat/chat-realtime.tsx`, `store/chat-store.ts`

### Sysbrazo

- `app/Events/Outbound/ClientIncidentDetected.php`, `ClientIncidentResolved.php`
- `app/Listeners/Webhooks/PublishClientIncidentWebhook.php`
- `app/Providers/EventServiceProvider.php`
- `tests/Feature/Webhooks/ClientIncidentEventsTest.php`

## Verification

- Builder: 78 + 23 focused tests passing; `check-types` passes; `pnpm lint` passes.
- Worker: 100 focused tests passing; `check-types` passes with 8 GB heap.
- Business: 12 focused tests passing; `check-types` passes with 8 GB heap.
- Worker-config: `check-types` passes.
- Database: migration generated, reviewed and applied locally; `db:check-drift` reports the schema in sync.

Not verified:

- Sysbrazo PHPUnit suite runs inside the `sysbrazo-app` Docker container: 268 tests passed (`tests/Feature/Webhooks`, `tests/Unit/Webhooks`, `tests/Unit/Services/Helpdesk`, `tests/Unit/Listeners`), with one pre-existing risky test. `vendor/bin/pint` passes.
- End-to-end delivery through a real Sysbrazo deployment, Reverb and PartyKit.
- Full build.

## Capacity probe (local)

`packages/database/scripts/bench-sysbrazo-context.ts` seeds synthetic conversations and contexts inside one transaction and rolls it back.

| Contexts | Seeded | Indexed lookup (500 clients) | Forced sequential scan |
|----------|--------|------------------------------|------------------------|
| 5,000 | 0.9 s | 7.0 ms | 3.8 ms |
| 100,000 | 16.6 s | 9.9 ms | 17.7 ms |

The lookup stays flat with the new `(sysbrazoClientId, expiresAt)` index; without it the cost grows with the table. The probe also exposed that the incident handler refreshed conversations serially, so it now reads snapshots with bounded concurrency (10) and reuses one snapshot per client/document.

Measured: database path and index behavior. Not measured: Sysbrazo response time, Redis/BullMQ lag under load, or multi-tab counter traffic.

## Product decisions applied

- Unverified ticket state shows an "Unverified" chip and stays out of both ticket filters; it is never treated as "no tickets".
- A conversation counts as having an open ticket when at least one verified provider reports one.
- Target latency is 60 seconds end to end: delivery backoff is 5/15/30s and the outbox sweeper uses a 30s grace with a per-minute schedule.
- Webhook authentication accepts the shared bearer token or an HMAC signature (`t=<unix>,v1=<hmac>` over `t.body`, 5-minute freshness window).

## Deviations from the plan

- The durable intent reservation was added as a table instead of reusing context columns, because the earlier design could not distinguish "context absent" from "never identified".
- Manual identification is enabled for every advisor with access to the conversation (product decision), not gated behind a new dedicated permission.
- Sysbrazo delivery still uses the existing `webhook_endpoints` registry. An outbox table (`sysbrazo.outbound_webhook_outbox`) was added, but the row is written by the event listener after the domain change commits — it is not part of the same transaction, so it closes queue/crash losses, not a crash between commit and listener.

## Activation checklist for an environment

1. `webhook_outbound_enabled` set to true in Sysbrazo.
2. A `webhook_endpoints` entry subscribed to `client.*` pointing at `https://<builder>/api/internal/sysbrazo/incidents`, with its bearer token set. Add `signing_secret` to that entry to sign deliveries.
3. `SYSBRAZO_INCIDENT_WEBHOOK_TOKEN` present in the builder environment with the same value. Optionally set `SYSBRAZO_INCIDENT_WEBHOOK_SECRET` to the same `signing_secret` to accept HMAC instead.

## Next steps

- Redmine ticket changes are published from the sync run; delivery still depends on the 30-minute schedule.
- Add a transactional outbox in Sysbrazo so a committed change cannot lose its webhook.
- Rollout items (monitoring dashboard, rollback plan, per-environment secrets) remain open; see task.md.
- Run the full build and deploy with the migration.
