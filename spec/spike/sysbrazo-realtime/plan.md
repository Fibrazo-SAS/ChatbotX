# Plan: Sysbrazo conversation context and realtime indicators

## Status and approval

- Specification: `spec/spike/sysbrazo-realtime/spec.md`.
- The user confirmed the 24-hour rule and approved the specification before this plan was written.
- This plan is a proposal. Creating it does not approve implementation, creation of `task.md`, test commands, migrations, service changes, production access, commits, or deployments.
- The two repositories must retain their existing unrelated worktree changes. Verify their status and diffs before editing; do not reset or replace files.

## Current evidence

- `apps/builder/src/features/contacts/queries/sysbrazo-support.query.ts` resolves support through a contact-level document; the context table is conversation-scoped. This permits the card and support operations to refer to different customers.
- `apps/worker/src/integration/handlers/received-message.ts` calls `refreshContext` inside the `incomingMessage` branch without an explicit `isNewMessage` or direction check at that call site. `refreshContext` currently refuses to renew a context that has already expired.
- `apps/builder/src/features/conversations/queries/list-conversations.query.ts` reads the stored context and ticket snapshot; it does not call Sysbrazo once per row on list load. The snapshot can become stale.
- Sysbrazo has `PublishOutboundEvent`, `EventEnvelopeBuilder`, and `DeliverWebhookJob`, but the existing path does not establish transactional outbox delivery or full ticket and incident coverage. Its delivery job currently supports an authorization header, four attempts, and a `webhooks` queue.
- `apps/realtime/src/parties/workspaces.ts` verifies a session on connection but the inspected path does not itself check membership of the requested room. `apps/realtime/src/lib/auth.ts` trusts an `Origin` header when selecting the token verification origin. Exploitability and external controls are unverified; address and test these boundaries before extending realtime use.

## Approach

Separate durable business state from transient UI notifications. Sysbrazo publishes a versioned, authenticated server-to-server change after the source state is recorded; ChatbotX durably accepts it and asynchronously updates authorized, active contexts. The inbox reads local state, and realtime signals it to reconcile. A bounded recovery process repairs missed events. Reverb remains available for Sysbrazo's existing consumers; direct subscription to one Reverb channel per customer is not the proposed integration.

The plan requires a source-of-truth contract. If a provider exposes only polling or incomplete changes, that provider remains explicitly unverified or subject to documented staleness until a supported recovery path exists. No claim of immediate Redmine changes is made solely from its scheduled sync.

### 1. Secure identity and support operations

1. Define the server-side permission for manual lookup and confirmation, the fields returned before confirmation, audit requirements, and user-facing failure behavior. Do not reuse `viewClientMultimedia` as proof of identity or mutation permission without a policy decision.
2. Resolve and authorize the `(workspaceId, contactId, conversationId)` relationship, then obtain the active customer from the conversation context server-side. Thread `conversationId` through ticket, note, diagnostic, ONU, and multimedia paths as required; preserve each existing resource-specific permission. Do not treat a browser-provided Sysbrazo client ID as authority.
3. Persist a successful manual identification only for that conversation. Do not update a shared contact `document_id` as the authority for support or emit that value to the workspace room. Guard concurrent identification, expiry, and subsequent lookups with an identity revision or equivalent conditional update; recheck before applying async results and immediately before starting external actions where feasible.
4. Renew only for a newly persisted contact-authored message while the same context remains active. Do not renew for outgoing messages, duplicate deliveries, historical imports, or older delayed events; define the timestamp and clock-skew policy before implementation. Prevent a renewal for an earlier identity from extending its replacement.
5. Verify all support callers, including workspace-token surfaces, and retain authorization and API compatibility deliberately. Where safe compatibility cannot be maintained, document a migration path rather than silently switching identity.

### 2. Event contract and Sysbrazo publication

1. Inventory authoritative transitions and affected-customer membership for Odoo, Krill, and Redmine. Fix or account for detected coverage gaps, including added/removed affected customers, incident resolution and overlapping incidents. Do not claim complete coverage until each source is tested.
2. Define a versioned envelope containing a stable event ID, source/integration identity, event type, occurrence time, affected customer identifiers, and a source sequence or equivalent ordering token. Avoid document numbers and unnecessary personal data. Define bounded batches and customer removal semantics.
3. Prefer an invalidation/change signal with an authoritative aggregate or bounded batched state refresh for changed active customers; select the exact contract after confirming source ordering and aggregate APIs. Do not blindly set `hasMassiveIncident = false` from a single incident resolution. Preserve `unknown` when a provider cannot be verified, and ensure counts account for pagination or a reliable aggregate.
4. Record source changes and event publication durably together where possible, using an outbox with a retrying dispatcher or an equivalent mechanism with documented guarantees. Evaluate reuse of the existing envelope, endpoint registry, and webhook job without assuming they already provide atomic delivery. Specify HMAC signing over the raw payload and timestamp, key rotation, replay protection, bounded retry and failed-event inspection; confirm compatibility before implementation.
5. For external providers that cannot emit immediate changes, document detection delay and implement or retain bounded source-side reconciliation. Never represent a periodically discovered update as immediate.

### 3. ChatbotX durable ingestion and processing

1. Add a dedicated server-to-server receiver that validates raw-body signature, timestamp, size, schema and trusted integration configuration. The sender does not choose arbitrary workspace access. Fail closed; avoid logging secrets or customer documents.
2. Persist receipt and deduplication by integration plus stable event ID before returning success. Atomically persist a processing/outbox record with the receipt so a crash between database commit and BullMQ enqueue cannot lose the event. A dispatcher or sweeper retries unprocessed records; a queue insertion alone is not proof of durability.
3. Process with bounded concurrency and retries, controlling ordering and idempotency across workers. Resolve all relevant workspaces through trusted integration mappings, then update only active contexts still matching the customer and identity revision. Protect against stale or reordered state, replacement, expiry and workspace blocking. Define how blocked workspaces are reconciled after unblocking.
4. Evaluate an index for the integration/workspace, external customer, and active-context lookup using representative query plans. Keep the list based on local snapshots. Avoid new direct database imports in `apps/` and `integrations/`.
5. Reconcile in bounded batches for active contexts on a measured schedule and after outages; deduplicate repeated customer lookups and use aggregate APIs where available. Record unknown/stale results rather than falsely reporting no tickets. Record metrics for receipt, age, retries, backlog, reconciliation, and latency.

### 4. Realtime and inbox reconciliation

1. Enforce workspace membership and applicable permissions for realtime connections; validate verification origins against a trusted allowlist and define behavior after access is revoked. Test both direct clients and any deployment proxy. This is a prerequisite for additional workspace events, not an assumption that the current deployment is exploitable.
2. After state commit, send a minimal invalidation or authorized signal without documents, customer identifiers, or customer details. Avoid depending on workspace broadcast delivery for correctness.
3. Reconcile visible badges, list membership under active filters, and counters. Batch and debounce updates without indefinitely delaying continuous traffic; avoid multiplying expensive aggregate queries for every changed customer and every browser. Reconcile after reconnection and when contexts expire, including an already-open view.
4. Verify horizontal realtime behavior in the deployment architecture before claiming cross-instance delivery. Realtime failures must not roll back durable state; reconnect and bounded reconciliation repair stale views.

## Expected files and areas

The following are impact areas, not a promise that every file will change. New paths are proposed; exact names and migrations must be confirmed during implementation. Materially different scope requires renewed approval.

### ChatbotX

- `packages/business/src/sysbrazo-client-multimedia/service.ts`, `packages/business/src/sysbrazo-client/service.ts`: identity lifecycle, conditional updates, snapshot and aggregate semantics.
- `packages/database/src/schema/sysbrazo-client-multimedia.ts` and, if needed, a new integration event schema and migration under `packages/database/`: active-client lookup, identity revision, durable receipt/outbox and indexes. Generate and inspect migration artifacts only under approved scope; applying any migration requires separate approval.
- `apps/worker/src/integration/handlers/received-message.ts`, `contact.ts`, and `tool-handler.ts`: contact-message renewal and existing identification paths. Add a dedicated processing path under the appropriate worker and worker-config packages if the approved design requires it.
- `apps/builder/src/features/contacts/api/private.ts`, `api/workspace-token.ts`, `queries/get-sysbrazo-client.query.ts`, `queries/sysbrazo-support.query.ts`, `schema/`, and `sysbrazo-panel/`: authorized conversation-scoped identification and support. Inspect each caller before altering public contracts.
- A new authenticated Sysbrazo webhook receiver under `apps/builder/src/app/` and matching public-route configuration in `apps/builder/src/proxy.ts`, if route-based reception is selected; exact route and trusted integration configuration remain to be designed.
- `apps/realtime/src/parties/workspaces.ts`, `apps/realtime/src/lib/auth.ts`, `apps/builder/src/features/chat/chat-realtime.tsx`, `apps/builder/src/features/chat/store/chat-store.ts`, `apps/builder/src/features/conversations/queries/`, and conversation UI: room authorization, signals, expiry, filtered lists and counts.
- Focused existing/new tests in the corresponding `apps/builder/__tests__/`, feature tests, `apps/worker/__tests__/`, `apps/realtime/`, and `packages/business/__tests__/` locations, following repository conventions.

### Sysbrazo

- `app/Providers/EventServiceProvider.php`, `app/Listeners/Webhooks/PublishOutboundEvent.php`, `app/Services/Webhooks/EventEnvelopeBuilder.php`, and `app/Jobs/Webhooks/DeliverWebhookJob.php`: event registration and delivery integration; inspect actual security and failure semantics before reuse.
- `app/Http/Controllers/Webhook/Odoo/MassiveIncidentWebhook.php`, `app/Console/Commands/Odoo/SyncMassiveIncidents.php`, Krill event/listener and correlation paths, and Redmine sync paths: authoritative transitions and affected-customer membership. Exact changes depend on provider coverage investigation.
- New outbox persistence and dispatcher, signing support and tests in Sysbrazo if chosen. Any database migration must be reviewed and separately approved before application.

### Documentation at closure

- `docs/context/feature/contact-sysbrazo-panel.md`, `docs/context/feature/sysbrazo-support-integration.md`, and `docs/context/feature/conversation-inbox-filters.md`; add operational details under `docs/context/` as necessary.
- SDD `task.md` before implementation and `context.md` on closure, each created or updated only within separately approved scope.

## Verification and rollout

1. Unit and integration tests: replacement A→B, two conversations for one contact, concurrent confirmation, cross-workspace and permission denial, expired contexts, incoming vs outgoing, duplicate and delayed messages, and no revival.
2. Delivery tests: invalid signatures, replay, duplicates, out-of-order changes, processing crashes, transaction/enqueue gap, retries, multiple workers, blocked/unblocked workspace, partial providers, pagination, overlapping incidents, and affected-customer additions/removals.
3. UI/realtime tests: badge and filter entry/exit, counter consistency, open-view expiry, dropped notifications, reconnect, revoked membership, and authorization to rooms. Avoid documents or client details in broadcasts and logs.
4. Run the smallest relevant tests first, then relevant typechecks and repository lint/type/test gates according to the testing skill. Test commands and environment changes need explicit approval; do not run them merely because this plan mentions them. The previous `@chatbotx.io/business` typecheck failed with Node heap exhaustion; raising its limit also needs approval.
5. Measure representative cardinality, bursts, worker and database load, event lag and multi-tab counter traffic in an approved non-production environment. Establish SLOs and capacity from those results.
6. Review migrations and operational configuration separately. Enable source publication and consumption behind an agreed rollout control only after security and recovery tests, with monitoring and rollback instructions. Applying migrations, provisioning secrets, restarting services, deployment, and production verification each need explicit approval.

## Risks and dependencies

- **High — wrong-customer operation or disclosure:** support must switch identity authority and enforce per-conversation access before enabling manual persistent identification.
- **High — missed or stale changes:** incomplete source coverage, gaps between commits and delivery, and Reverb/realtime disconnection require durable publication, reconciliation, and explicit unknown state.
- **High — cross-workspace realtime exposure:** static authorization findings require controlled verification and a fix before new payloads are sent.
- **High — write races and fan-out:** out-of-order events, multiple workers, replaced identities, and large incidents require revision guards, batching, and capacity measurement.
- **Medium — API compatibility and schema:** existing workspace-token callers and migration rollout require inspection and an approved transition.
- Provider availability, credentials, actual deployment topology, incident semantics and non-production test data remain unverified.

## Decisions required before implementation

1. Approve this plan and a concrete first implementation scope; permission to write the plan is not implementation approval.
2. Define manual identification permission, pre-confirmation response, audit expectations, and stale/unknown UI. Do not guess when these affect access or product behavior.
3. Agree on per-provider source coverage, event ordering and authoritative aggregate contract, as well as latency and recovery objectives.
4. Confirm the local test environment and get specific approval for state-changing commands, test runs, generated migrations, and any service operations.
