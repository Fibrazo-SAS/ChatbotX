# Specification: Sysbrazo conversation context and realtime indicators

## Ticket

- **Tracker:** Spike
- **Ticket URL:** Not assigned
- **Priority:** To be agreed
- **Goal:** Keep a conversation's current Sysbrazo client and ticket and mass-incident indicators accurate without querying Sysbrazo for every conversation on each inbox refresh.
- **Status:** Draft for review. Approval to write this specification does not approve the plan, implementation, migrations, deployment, or production operations.

## Problem

A contact can ask about different customers in the same conversation. The inbox must show the last identified customer's data for a limited period, without treating that customer as a permanent property of the contact. Tickets, notes, diagnostics, and other support operations must not act on another customer's data.

The conversation list already reads a locally stored ticket snapshot. That avoids a Sysbrazo request per row on each list load, but the snapshot can become stale when a ticket or incident changes after identification. With approximately 130,000 customers and potentially thousands of open conversations, routine per-conversation polling would put unnecessary pressure on Sysbrazo and the inbox.

Static inspection found Sysbrazo Reverb broadcasts for some per-client mass-incident alerts, internal Odoo and Krill events, and an outbound webhook framework. These do not establish complete coverage of ticket and incident changes. ChatbotX realtime provides notifications but does not establish durable delivery. Deployment configuration and source-provider latency have not been verified.

## Confirmed business rules

1. Identity is scoped to the conversation, not permanently to the contact. The latest successfully identified customer replaces the previous customer in that conversation.
2. A confirmed identity is initially valid for 24 hours. A new message from the contact while the context is active renews it for another 24 hours. An advisor message does not renew it.
3. After 24 hours without a contact message, the customer's data and indicators are no longer displayed. A later message does not revive an expired identity; the customer must be identified again.
4. A different conversation belonging to the same contact may have a different active customer. No support data or action may cross those conversation contexts.
5. Ticket and incident changes should appear nearly immediately when the source makes them available. A numerical latency target remains to be agreed and measured.

## Acceptance criteria

### Identity and expiry

- [ ] Identifying customer B after customer A replaces A's identity, support data, and indicators in that conversation. A delayed lookup, event, or background job for A cannot restore or update A's data in B's context.
- [ ] The customer card and all relevant support reads and mutations, including tickets, notes, diagnostics, and multimedia, resolve the current authorized conversation context server-side. A shared contact document is not used as the authority for these operations.
- [ ] Two conversations of the same contact can hold different customers without leaking data or performing actions for the wrong customer.
- [ ] A new contact message renews only an unexpired context. Advisor messages, duplicate deliveries, and historical imports do not incorrectly extend or revive it. Message timestamps and out-of-order delivery are handled consistently.
- [ ] Expired data and indicators disappear from an already open inbox without requiring an external Sysbrazo request; expired contexts cannot be reactivated by an event or message alone.
- [ ] If identification fails or permission is missing, no identity is confirmed and no unrelated customer's data is exposed. Manual lookup authorization and the information exposed before confirmation are explicitly defined and tested.

### Ticket and incident state

- [ ] Loading, refreshing, or filtering the conversation list uses local state and does not issue a Sysbrazo request per conversation.
- [ ] Changes to relevant ticket and incident state update all matching active conversation contexts for the correct integration and workspace. Context replacement and expiry are checked when applying the change.
- [ ] Opening, closing, reopening, and changes in affected customers are covered for each supported source, with gaps identified before that source is considered complete.
- [ ] Resolving one incident or closing one ticket does not clear an indicator while another qualifying incident or ticket remains active. Counts and displayed identifiers follow a documented definition.
- [ ] An unavailable or partially verified source is not reported as confirmed absence of tickets or incidents. Freshness and failure behavior are visible or otherwise explicitly agreed.
- [ ] The existing snapshot request fetches only the first page of up to 100 tickets; complete counts must not be assumed without validating pagination or a source-side aggregate.

### Delivery and recovery

- [ ] Server-to-server events are authenticated, versioned, validated, protected against replay, and scoped to a trusted integration. Sender-provided workspace or conversation IDs are not accepted as authority.
- [ ] Receipt is acknowledged only after durable acceptance. Duplicate, delayed, reordered, and concurrently processed events cannot corrupt the current state.
- [ ] Failed deliveries and processing are retried with bounded policies and observable failure handling. A recovery path reconciles affected active contexts after missed events, outages, or reconnects.
- [ ] The design addresses the gap between committing a Sysbrazo change and delivering its event; an outbox or an alternative with equivalent documented guarantees is evaluated in the plan.
- [ ] A mass incident affecting many customers is processed with bounded concurrency and batching. Work is limited to relevant active contexts rather than all customers or all conversations.

### Inbox and security

- [ ] Realtime updates visible indicators, filtered list membership, and counters. Reconnection and expiry trigger reconciliation even if a realtime notification was missed.
- [ ] Subscription to a workspace realtime room requires verified authorization for that workspace. Origin verification and permission changes on long-lived connections are assessed and tested.
- [ ] Realtime payloads do not expose document numbers, external customer IDs, or customer details to unauthorized room subscribers. Reads remain subject to workspace and contact permissions.
- [ ] Monitoring covers event age, end-to-end latency, backlog, retries, permanent failures, reconciliation, and load. Capacity tests use representative active contexts, concurrent agents, event bursts, and provider behavior before throughput or latency is promised.

## Scope and exclusions

- In scope: conversation-scoped identification, expiry, support isolation, ticket and mass-incident synchronization, inbox indicators, filters and counters, delivery recovery, and associated security.
- In scope for investigation: source coverage and provider latency for Odoo, Krill, and Redmine; actual deployment topology and realtime fan-out.
- Out of scope: creating or linking a real Gaiia customer without an agreed contract; changing the unrelated quick-reply editor; applying migrations or changing production as part of this specification.
- A client identifier or incident event supplied by a browser is not proof of authorization or identity.

## Skills and rules

Load as applicable before implementation: `security-review`, `reliability-concurrency`, `business-data-access`, `worker-development`, `orpc-api`, `drizzle-database`, `builder-ui-i18n`, and `testing-workflow`.

- Preserve workspace and tenant isolation; authorize both webhook integration and user-facing reads and mutations.
- Do not import `db` directly from app or integration layers. Use business services or database repositories.
- Use translations for new user-facing text. Do not introduce dependencies or change infrastructure without approval.
- Preserve unrelated worktree changes. Schema changes, migrations, service restarts, production actions, commits, and deployments require their own approval.
- The existing workspace-scoped worker guard policy must be respected; the plan must define how blocked workspaces recover after unblocking without silently losing state.

## Open questions and constraints

1. Which providers can emit authoritative ticket changes immediately, and which require source-side changes or bounded reconciliation? Redmine's inspected synchronization is scheduled every 30 minutes; production configuration is unknown.
2. What latency, acceptable staleness, active-context volume, event rate, and outage recovery objectives should be used for capacity testing?
3. Which events constitute a new contact message across each channel, and how should event time, historical imports, and clock skew be handled?
4. What permission authorizes manual identification and which customer fields may be shown before confirmation?
5. How should unverified or stale ticket and incident state appear in the inbox, filters, and counters?
6. What are the authoritative ticket and incident definitions across providers, including overlapping incidents and affected-customer removals?
7. What source contract, integration-to-workspace mapping, retention policy, signing/key rotation, and recovery mechanism will be used?

## Evidence reviewed

- `packages/database/src/schema/sysbrazo-client-multimedia.ts`: conversation context and local ticket snapshot.
- `packages/business/src/sysbrazo-client-multimedia/service.ts` and `apps/worker/src/integration/handlers/received-message.ts`: context activation and renewal path.
- `apps/builder/src/features/conversations/queries/list-conversations.query.ts` and `build-conversation-where.ts`: local inbox state, filters, and counts.
- `apps/builder/src/features/contacts/queries/sysbrazo-support.query.ts`: current support resolution requires conversation-scoped review.
- `apps/realtime/src/parties/workspaces.ts` and `apps/realtime/src/lib/auth.ts`: realtime room and session verification paths; authorization concerns are static findings requiring controlled validation.
- Sysbrazo `app/Http/Controllers/Webhook/Odoo/MassiveIncidentWebhook.php`, `app/Providers/EventServiceProvider.php`, and `app/Jobs/Webhooks/DeliverWebhookJob.php`: source events and existing outbound webhook infrastructure.

## Documentation to update at closure

- `docs/context/feature/contact-sysbrazo-panel.md`
- `docs/context/feature/sysbrazo-support-integration.md`
- `docs/context/feature/conversation-inbox-filters.md`

Any additional operational or integration documentation will be identified in the plan. No documentation outside this specification is changed by its creation.
