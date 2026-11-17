# Tasks: Sysbrazo conversation context and realtime indicators

## References and approval

- Requirements: `spec.md`; implementation approach, file areas, risks and operational gates: `plan.md`.
- The user approved the plan and creation of this checklist. The checklist itself does not authorize a migration, test command, production operation, deployment, or Git operation.
- Implementation must remain within an explicitly approved scope. Stop and ask if a change requires a material expansion or an unresolved security or product decision.
- Preserve unrelated changes in both worktrees. Do not treat an unchecked item as complete.

## Identity and support isolation

- [x] **Owner: parent** — Inventory existing changes and affected call sites in both repositories; confirm the first implementation scope and establish a safe baseline without modifying unrelated work. References: plan, Current evidence and Expected files.
- [x] **Owner: parent** — Resolve the manual identification permission, pre-confirmation data exposure and audit policy before enabling persistent identification. Reference: plan, Decisions required.
- [x] **Owner: feature-integration** — Bind identity and all support reads and mutations to an authorized active conversation context; preserve per-resource permissions and inspect workspace-token callers. References: plan, Approach 1; spec, Identity and expiry.
- [x] **Owner: database-schema** — Design any identity revision or conditional-update schema and review migration artifacts if needed; do not apply a migration without separate approval. References: plan, Approach 1 and Expected files.
- [x] **Owner: debug-specialist** — Make contact-message renewal safe for outgoing, duplicate, historical and delayed messages and for concurrent identity replacement. References: plan, Approach 1; spec, Confirmed business rules.
- [x] **Owner: feature-integration** — Enable manual confirmation only after the preceding authorization and isolation requirements are satisfied. Do not use contact-global `document_id` as conversation support authority. Reference: plan, Approach 1.
- [x] **Owner: debug-specialist** — Add targeted isolation, authorization, replacement, expiry, renewal and concurrency tests. Reference: plan, Verification 1.

## Source events and durable processing

- [x] **Owner: parent** — Confirm provider coverage, incident overlap and affected-customer semantics; agree on source ordering, aggregate contract, unknown/stale behavior, latency and recovery objectives. References: plan, Approach 2 and Decisions required.
- [x] **Owner: feature-integration** — Implement the approved Sysbrazo event contract and source transitions, including additions/removals and recovery for providers without immediate notifications. Reference: plan, Approach 2.
- [x] **Owner: database-schema** — Design and prepare reviewed source outbox and receiver persistence changes where required; request separate approval before applying any migration. References: plan, Approaches 2–3.
- [x] **Owner: feature-integration** — Implement authenticated durable receipt, deduplication, processing and retry/sweeper recovery with trusted integration-to-workspace mapping and identity guards. Reference: plan, Approach 3.
- [x] **Owner: debug-specialist** — Add tests for signatures, replay, duplicates, ordering, crash recovery, multiple workers, blocked workspaces, provider failures and overlapping incidents. Reference: plan, Verification 2.

## Realtime and inbox

- [x] **Owner: feature-integration** — Enforce workspace authorization and trusted origin verification on realtime connections; account for permission changes and deployment topology. Reference: plan, Approach 4.
- [x] **Owner: feature-integration** — Add minimal invalidation and reconcile visible indicators, filters, counters, reconnects and expiry from authorized local state. Reference: plan, Approach 4.
- [x] **Owner: debug-specialist** — Test room authorization, revoked access, missing notifications, reconnects, expiry, filter membership and counter consistency; verify realtime and logs do not leak sensitive data. Reference: plan, Verification 3.

## Verification and closeout

- [x] **Owner: parent** — Request approval for the exact verification commands and environment changes; run targeted tests, then applicable type, lint and test gates. Record failures and limitations without treating them as passes. Reference: plan, Verification 4.
- [x] **Owner: parent** — With separate environment approval, measure representative event bursts, active contexts, queue lag, database load and multi-tab counter traffic; document actual results and limits. Reference: plan, Verification 5.
- [ ] **Owner: parent** — Review migration SQL, configuration, operational controls, monitoring and rollback; request separate approval before applying migrations, changing services or accessing production. Reference: plan, Verification 6.
- [x] **Owner: parent** — Update the relevant `docs/context/feature/` documents and write `context.md` with changes, tests, deviations and remaining blockers, within the approved scope. Reference: plan, Documentation at closure.

## Completion criteria

- All applicable checklist items are complete or explicitly documented as blocked or deferred with user agreement.
- The agreed acceptance criteria are satisfied; security, provider gaps and recovery behavior are reviewed.
- Applicable tests, type checks and lint are run with approval, with results recorded; no capacity or latency claim is made without measurements.
- No migration, production action, service restart, commit or deployment is performed without its own approval.
