# Tasks: Agent message delivery and read status

## Status and execution boundary

The user approved [plan.md](plan.md), including proposed D1-D5 resolutions, and the scoped local verification ("perfecto empieza"). Implementation is authorized within that scope. T01 records the verified targets; no service start, persistent-data operation, production access, real send, or Git mutation is authorized.

Owner labels describe responsibility. They do not indicate that a subagent has been launched.

The user subsequently approved extending sent/delivered/read indicators to
all channels using real channel signals. This supersedes the WhatsApp-only
receipt scope recorded in T01; unsupported provider signals remain blockers.

## Ordered checklist

- [x] T00: Capture the ticket/design baseline, the all-received-errors clarification, and the proposed implementation plan.
  - Owner: `parent`
  - References: [specification](spec.md), [plan approach](plan.md#approach).
  - Deliverable: `spec.md`, `plan.md`, and this checklist; no application changes.

- [x] T01: Confirm implementation approval and establish verification targets.
  - Owner: `parent`
  - References: [approval gates](plan.md#execution-and-approval-gates), [verification](plan.md#verification).
  - Approved policies: D1 correct `130403` enrichment; D2 disable retry for known no-retry, active wait/send, closed WhatsApp window, or unsafe history; D3 #15954 remains a blocked functional-link dependency; D4 capture errors across shared provider paths and add new receipt status tracking for WhatsApp only; D5 track parts individually, retry only failed/not-dispatched parts, and preserve ambiguous outcomes.
  - Implementation changes now span the builder, worker, database, business, SDK, WhatsApp integration, realtime config, tests, and the SDD/context documents listed here.
  - Verified Vitest's shared test setup defaults database/Redis/S3 targets to non-routable `127.0.0.1:1`; tests requiring remote services must still be individually checked.
  - Before builder edits, read the applicable installed Next.js guide and consult UI guidance. Do not start services, change Git state, or run migrations.

- [x] T02: Add shared delivery/error/attempt contracts and preserve all received error information.
  - Owner: `feature-integration`
  - References: [P1](plan.md#p1-error-and-delivery-contracts), [error coverage](spec.md#coverage-of-all-received-errors).
  - Add the optional versioned delivery structure and safe provider/transport/local error contract.
  - Retain unlisted numeric/string codes, code `0`, original messages, and safe details. Keep internal unknown sentinels distinct from provider codes.
  - Add focused contract/normalization tests, including namespace separation.

- [x] T03: Implement atomic shard-aware state changes and send/retry claims.
  - Owner: `database-schema`
  - References: [P2](plan.md#p2-shard-aware-atomic-persistence), AC4, AC14, AC17.
  - Scope updates by workspace/message/time and relevant inbox. Preserve unrelated JSON attributes.
  - Reject stale revisions/attempts and report persistence failures. Keep legacy `sendError` compatible.
  - Test concurrent claims and updates. No DDL or migration execution is planned.

- [x] T04: Add business delivery orchestration, retry validation, and authoritative window checks.
  - Owner: `feature-integration`
  - References: [P3](plan.md#p3-business-service-and-sendretry-ownership), [P9](plan.md#p9-whatsapp-window-notice-and-linked-ticket-boundary), AC10, AC17, AC20.
  - Validate ownership, conversation, inbox, outgoing kind, retry eligibility, and current WhatsApp window.
  - Handle queue-enqueue failure and abandoned claims without issuing a second active attempt.
  - Test missing/invalid timestamps and cross-workspace/message mismatches.

- [x] T05: Connect persisted outgoing message producers to the shared lifecycle.
  - Owner: `feature-integration`
  - References: [P4](plan.md#p4-shared-send-path-error-coverage), AC1, AC8, AC12, AC16, AC21.
  - Cover regular sends, bot/flow messages, and visible template messages.
  - Capture every received failure without consulting the enrichment catalog.
  - Reuse original send descriptors and preserve analytics, quotas, coexist deduplication, and automation behavior.
  - Test immediate errors from WhatsApp, Meta adapters, Telegram, and non-provider failures.

- [x] T06: Track WhatsApp provider parts, IDs, partial outcomes, and callback correlation.
  - Owner: `feature-integration`
  - References: [P5](plan.md#p5-whatsapp-parts-and-correlation), D5, AC15.
  - Add optional runtime progress hooks without serializing functions into jobs.
  - Persist part outcomes during the send loop and retain all provider IDs.
  - Add validated opaque callback correlation for library/raw/BSUID sends.
  - Resume only eligible failed/not-dispatched parts. Preserve accepted and ambiguous outcomes.
  - Test text/attachment combinations, partial rejection, and invalid/old correlation.

- [x] T07: Process complete WhatsApp status batches and persist asynchronous failures.
  - Owner: `debug-specialist`
  - References: [P6](plan.md#p6-whatsapp-webhook-batches-and-receipt-processing), AC2, AC3, AC4, AC12, AC13.
  - Extract every status without duplicating the middleware's first event.
  - Preserve incoming/coexist/automatic-event behavior, phone/BSUID matching, conversation read tracking, and template callbacks.
  - Test duplicated/out-of-order receipts, direct reads, failures, legacy fallback, and stale attempts.

- [x] T08: Add revision-aware realtime delivery updates and persisted resource exposure.
  - Owner: `feature-integration`
  - References: [P7](plan.md#p7-realtime-and-reload-consistency), AC12, AC20.
  - Add the typed event and update message resource/store boundaries.
  - Reconcile early events, stale creation snapshots, reconnects, and conversation switches.
  - Test parity between reloaded messages and realtime state.
  - Follow-up: successful send and WhatsApp receipt persistence now enqueue the typed update event; enqueue failure is isolated from completed send/receipt work.

- [x] T09: Add the authorized retry action and integrate the existing send worker.
  - Owner: `feature-integration`
  - References: [P3](plan.md#p3-business-service-and-sendretry-ownership), [P8](plan.md#p8-retry-action-and-advisor-ui), D2, AC8, AC14, AC17.
  - Accept message identity only; derive recipient/content/attachments from trusted persisted state.
  - Apply existing owner/quota/trial guards, current retry policy, and messaging-window checks.
  - Reuse the claimed attempt/queue identity and original visual message.
  - Test repeated clicks, automatic/manual overlap, enqueue failure, and repeated rejection.
  - Security review confirmed the action is workspace-authenticated and owner/quota-gated by `workspaceActionClient`; message, conversation, inbox, and delivery claim reads/writes are scoped and cross-checked. The existing chat worker rejects blocked workspaces before dispatch.

- [x] T10: Implement the advisor-only footer, provider error card, and translations.
  - Owner: `feature-integration`
  - References: [P8](plan.md#p8-retry-action-and-advisor-ui), AC5, AC6, AC7, AC9, AC16, AC18, AC19.
  - Match A-17/A-19, with visible time, labels, gray/blue marks, red warning, and retry styling.
  - Show original provider text/safe details for all errors; apply optional channel-scoped catalog context.
  - Implement keyboard access, viewport-safe positioning, pending retry state, and approved disabled-action explanations.
  - Update `en`, `es`, `pt-BR`, and `pt-PT`. Preserve guest-webchat and comment behavior.

- [x] T11: Implement the WhatsApp A-18 notice and server/UI window consistency.
  - Owner: `feature-integration`
  - References: [P9](plan.md#p9-whatsapp-window-notice-and-linked-ticket-boundary), AC10, AC11, AC20.
  - Render the yellow notice, channel indicator, and non-editable tools for the relevant inbox.
  - Handle time-boundary expiry, a later customer response, and stale `131047` events.
  - Define the template-entry integration boundary without a fake destination.
  - The functional link remains blocked by T12; T11 alone does not satisfy the complete A-18 interaction.

- [ ] T12: Wire and verify the functional template-entry link when #15954 supplies its entry point.
  - Owner: `feature-integration`
  - References: [D3](plan.md#proposed-resolutions-for-approval), [linked-ticket conflict](spec.md#related-ticket-conflict-sending-a-template-does-not-itself-reopen-free-form-messaging).
  - Dependency: an approved and available #15954 entry point.
  - Do not build the template form or simulate reopening by updating incoming timestamps in this ticket.
  - Keep this task blocked and the full interaction unaccepted until the dependency is available.

- [ ] T13: Run feature regressions, concurrency/security review, and the implementation quality gate.
  - Owner: `debug-specialist`
  - References: [verification](plan.md#verification), AC1-AC21.
  - Complete focused regressions for each changed boundary, including every received error regardless of catalog membership.
  - Run lint, touched-workspace typechecks, affected suites, and coverage with the 80% threshold enabled.
  - Verify tenant scoping, provider-text safety, attempt ownership, part retries, and no newly introduced direct app-layer database access.
  - Compare A-17/A-18/A-19 visually on an authorized local instance; request permission before starting a service if needed.
  - Report unrun checks and the #15954 dependency separately from completed tests.
  - Completed: retry workspace/owner scoping review; touched-workspace typechecks; focused regressions and changed-file lint; `git diff --check`. Focused tests passed in builder (65), worker (97), database (51), SDK (8), WhatsApp (6), and business (7), plus retry-action (5), read-receipt (15), and message-item/avatar (11) targeted tests. Counts reflect the recorded focused runs, not complete workspace suites.
  - Incomplete: root `pnpm lint` reports unrelated existing errors in `nav-main.tsx`, `workspace-sidebar-provider.tsx`, and `chat-layout.tsx`; root coverage failed because `integrations/tiktok` lacks `@vitest/coverage-v8` and global thresholds were not met; visual/keyboard QA was not run because no service was started.
  - Follow-up: builder message-item tests (9) and worker send/read-receipt tests (33) passed; builder and worker typechecks plus focused Ultracite passed. A mistakenly broad builder test invocation passed 2,627 tests and timed out in one unrelated native-canvas test.
  - Unified-pipeline follow-up: worker read-receipts, send-message-handler and both Instagram receipt suites (51 tests), builder webchat receipt and API delivery tests (34), Messenger suite (220), Zalo suite (38) and API integration (4) passed. Typechecks passed for builder, worker (8 GB heap), database, worker-config and the API, Instagram, Instagram-Facebook, Messenger and Zalo integrations. The delivery transition is now channel-agnostic and no longer gated on WhatsApp.
  - Remaining acceptance blocker: Telegram cannot report delivery or read through its Bot API. Recorded as D6 in the specification; see the channel matrix in `context.md`.

- [x] T14: Write implementation context and report completion or remaining blockers.
  - Owner: `parent`
  - References: [documentation deliverables](spec.md#documentation-to-update-at-implementation-closure), [risk assessment](plan.md#risk-assessment).
  - Create `docs/context/feature/message-delivery-status.md` and `spec/feature/15953/context.md`.
  - Record changed files, approved deviations, actual tests/coverage, manual QA, and any executed subagents.
  - Do not mark T12 or the whole ticket complete while its entry point is unavailable.
  - Leave staging, commits, and pushes outside this task unless explicitly authorized.

## Completion criteria

- [x] The implementation plan and policy proposals are explicitly approved.
- [ ] All applicable specification criteria have acceptance evidence.
- [ ] All received errors retain their original available provider information, including unlisted codes.
- [ ] Confirmed message states survive reload and do not regress.
- [ ] Retry does not duplicate accepted parts or create concurrent local attempts.
- [ ] Lint, touched-workspace types, tests, and required coverage pass without bypasses.
- [ ] Visual and keyboard checks are recorded.
- [ ] The #15954 template link is functional, or the feature remains explicitly blocked from complete acceptance.
- [x] Context documentation records the actual outcome and any blockers.
