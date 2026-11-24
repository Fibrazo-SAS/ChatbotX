# Implementation plan: Agent message delivery and read status

## References and approval

- Specification: [spec.md](spec.md)
- Ordered work: [task.md](task.md)
- Ticket: https://redmine.fibrazo.com.co/issues/15953
- Design: https://www.figma.com/design/YkSeUiRk5ZobmfgG90EP31/Chatbotx?node-id=327-1524

Status: approved by the user ("perfecto empieza"); implementation was executed within the approved scope.

The user approved implementation of this plan, including proposed D1-D5 resolutions, and the scoped local verification. Implementation and focused local verification are recorded in [context.md](context.md).

Approving this plan authorizes the scoped local changes and verification described here. It does not authorize Git mutations, persistent-data migrations, service startup, real provider sends, production access, or implementing ticket #15954.

## Approach

Reuse the existing message repository, `MessageService`, SDK `ChannelError`, chat queue, and realtime transport. Add a per-message delivery record with attempt/part identity and preserve every error received by the shared send path.

The WhatsApp catalog enriches errors with approved explanations and actions. Capturing or showing an error never depends on catalog membership. Preserve the provider's actual message and safe details even when a catalog explanation exists.

Use existing `Message.contentAttributes` JSON for the new record. Preserve `sourceId` and `sendError` for compatibility. No new database table, column, package, third-party dependency, environment variable, or feature flag is proposed.

The record is proposed as a versioned `contentAttributes.delivery` subtree. Its final types and helper names will be added during implementation; the names in this plan describe new code, not existing APIs.

### P1: Error and delivery contracts

Define a shared, validated delivery/error structure containing:

- Channel/provider identity and a bounded versioned record.
- Message identity, attempt identity, revision, and per-part identity.
- Internal send phase and confirmed provider outcome, kept separate from the four visible labels.
- Provider message IDs and timestamps where supplied.
- Error source: provider, transport, or local application.
- Actual provider code/subcode, HTTP status, original message, safe details, and available retry timing/permission.

Accept string and numeric provider codes, including `0`. Treat absent provider codes as absent; the SDK's `-1` sentinel is not a provider code.

Reuse the SDK's existing error normalization. Preserve useful origin details that normalization currently drops, and keep safe original `Error.message` information when a failure is not an `SdkException`. Do not serialize arbitrary error objects, request headers, URLs with credentials, tokens, or complete provider payloads.

Known-code lookup happens after an error has been captured. An unlisted code has the same persistence, realtime, and display path as a listed code.

### P2: Shard-aware atomic persistence

Extend the message repository with narrow delivery operations scoped by `workspaceId`, message ID, `createdAt`, and contact inbox where applicable:

- Initialize tracking without replacing unrelated content attributes.
- Claim a send/retry attempt with compare-and-set semantics.
- Record individual part acceptance, receipt, or failure.
- Advance confirmed success state without regression.
- Return the updated record/revision for realtime publication.

Use an atomic JSON-subtree update with a revision/attempt condition or a shard-local row lock. Do not read a message and later write back the entire stale `contentAttributes` object.

Propagate write failures to the caller. A missing update must not be reported as a successful state transition.

Keep `sendError` synchronized as a compatibility display field. Structured error information is authoritative for the new UI.

This approach avoids schema migrations across message shards. Historical rows without tracking retain a conservative display fallback and do not acquire fabricated delivered/read confirmation.

### P3: Business service and send/retry ownership

Add delivery methods to the existing message business boundary for initialization, state changes, retry eligibility, and attempt claims. App and integration code must not add direct database access.

The service validates that the message belongs to the workspace, conversation, and inbox and is an outgoing message eligible for the requested operation.

Reuse the existing send worker rather than creating a parallel sending system. Recheck trial/owner/quota and messaging-window restrictions through the applicable existing guards.

Use one attempt identity and a deterministic queue identity for a claim. Repeated clicks and duplicate jobs cannot acquire a second active dispatch for the same attempt.

Handle queue-enqueue failure and abandoned claims explicitly. Retrying the claim/enqueue operation must recover the same attempt without creating a second send. Do not assume a database transaction also commits a Redis queue operation.

### P4: Shared send-path error coverage

Connect the shared sender, flow-step sender, and visible template-message senders to the new delivery service:

- Initialize tracking for a persisted outgoing row before dispatch.
- Keep queueing distinct from provider acceptance.
- Record successful provider acceptance and all returned provider IDs.
- Record any received error, including unlisted codes, with its actual channel and original safe text/details.
- Clear a superseded failure only when the applicable retry succeeds.
- Preserve existing analytics, outbound automation, bot quotas, coexist deduplication, and template callbacks.

Retries reuse the original message and its stored send descriptor. They must not create another visible bubble, re-upload existing attachments unnecessarily, or restart the original flow/outbound automation.

Historical rows that lack enough information to reconstruct a safe send show the error but do not offer a misleading executable retry.

Keep the changes to adapters limited to preserving error information and supporting tracked sends. Do not rewrite provider clients or change their unrelated automatic-retry policies.

### P5: WhatsApp parts and correlation

Use stable part identities for text and each attachment/provider message produced by one visible message.

Extend the SDK handler contract with optional runtime tracking/progress hooks where needed. Functions are constructed inside the worker and are never serialized into BullMQ job data. Existing integrations remain compatible when no tracking hook is supplied.

For WhatsApp:

- Declare the parts before dispatch and persist each accepted provider ID before sending the next part.
- Include bounded `biz_opaque_callback_data` correlation for message/attempt/part identity in both library and raw/BSUID sends. The installed library supports this field on `sendMessage` and status callbacks.
- Validate callback correlation against the integration-resolved workspace/inbox and stored message/attempt. Callback data is a lookup hint, not authorization.
- Retain the existing first `sourceId` behavior for compatibility while the delivery record tracks all parts.
- A retry dispatches only failed or not-yet-dispatched parts; already accepted parts are not blindly resent.
- If a provider outcome is ambiguous after a network failure, retain that uncertainty. Do not claim exactly-once provider delivery or automatically replay the uncertain part as if rejection were confirmed.

### P6: WhatsApp webhook batches and receipt processing

Extract all relevant statuses from the raw webhook envelope after the existing request validation. Do not rely on the installed middleware's first-status-only parsing.

Preserve the existing incoming-message, coexist, and automatic-event paths. Do not dispatch the first status twice through the old and new paths.

Carry status, timestamp, provider ID, recipient identity, optional correlation, and safe error data to the worker. Support `sent`, `delivered`, `read`, and `failed`.

Resolve new tracked messages by validated correlation. Keep a scoped provider-ID fallback for older messages without correlation.

Use the delivery service for immediate and asynchronous outcomes. Reject stale-attempt updates and ignore lower-rank success events. A part already confirmed delivered/read must not be downgraded by a contradictory stale failure.

Keep conversation-level read tracking and existing domain events/template postbacks. State persistence/realtime processing must not create additional message-send analytics or repeat callbacks merely because the UI retries or a duplicate receipt arrives.

### P7: Realtime and reload consistency

Add a typed message-delivery update event to the existing realtime union.

Include message/conversation/inbox identity, revision, attempt identity, and the bounded delivery record. Do not send raw exception objects.

Update the chat store only for the applicable message and conversation. Use revisions and attempt identity to reject stale snapshots/events.

Handle delivery events arriving before the corresponding `messageCreated` snapshot. Reconcile active message state after reconnect so a missed realtime event does not leave a stale status indefinitely.

Keep persisted query results and realtime updates consistent. Do not infer individual message reads from `Conversation.contactLastReadAt`.

### P8: Retry action and advisor UI

Add a workspace-authorized retry action that calls the business service and queues the claimed attempt. The client never supplies a new recipient, original content, or provider identity for the retry.

Add an advisor-only message footer and failure card:

- Match A-17/A-19 time, marks, labels, colors, spacing, arrow, and outlined retry control.
- Keep normal outgoing bubble appearance.
- Show the original provider error text/safe details for every received error; known WhatsApp mappings add context.
- Use the correct provider label and a translated no-code fallback where necessary.
- Disable repeated retry interaction while the request/attempt is active.
- Use the existing shared popover primitives with keyboard access, dismissal, and viewport collision handling.
- Keep guest webchat and comment behavior unchanged.

Use translation keys across the repository's current `en`, `es`, `pt-BR`, and `pt-PT` locales.

### P9: WhatsApp window notice and linked-ticket boundary

Reuse the existing messaging-window logic through a shared business validation boundary for normal sends and retries. Keep channel-specific restrictions distinct.

Use the relevant contact inbox, not an unrelated first inbox. Missing/invalid WhatsApp last-incoming timestamps are not proof of an open window; proposed behavior is to block free-form sends until a permitted window is known.

Replace the neutral WhatsApp notice with A-18's yellow notice, wording, channel indicator, and disabled tools. A later customer response can reopen the permitted window; a stale `131047` must not close it again.

Do not reset incoming timestamps when the business sends a template.

The chat currently has no template-send entry point. Implement the notice's integration boundary, but keep the functional `Haz clic aquí` wiring as a release dependency on #15954. Do not ship a dead link or mark the complete A-18 interaction accepted without that integration.

Other independent tasks can proceed after plan approval. This dependency must remain visible in the checklist and final report.

## Proposed resolutions for approval

These proposals are not recorded as product decisions until the plan is approved:

| Decision | Proposed resolution |
| --- | --- |
| D1: `130403` meaning | Preserve the provider error and use Meta's documented meaning for enrichment: the business blocked the user. Do not encode the ticket's reversed explanation. No Redmine mutation is included. |
| D2: Manual retry | Show the control but disable it with an explanation for explicit provider do-not-retry cases, an active retry wait, a closed window, an active send, or an unreconstructable historical payload. Known correctable failures and unlisted definitive failures may be retried manually when current guards permit. Catalog membership never controls error visibility. |
| D3: Template link | Treat working template-form entry as a dependency on #15954. Implement independent work without a fake link; keep the full A-18 interaction blocked for release until the destination exists. |
| D4: Channel scope | Superseded by the user's follow-up: implement sent/delivered/read indicators across all channels using real signals, extending receipt handling where feasible. Preserve provider-specific limitations as explicit blockers; never fabricate a delivery or read receipt. The initial approval had limited new per-message receipt integrations to WhatsApp. |
| D5: Partial sends | Keep one visible message with per-part tracking. A failure in a required part produces `Sin enviar`; delivered/read requires all required parts to reach that level. Retry only failed/not-dispatched parts and preserve accepted parts. Ambiguous transport outcomes are not treated as confirmed rejection. |

## Files affected

Paths below are the expected ownership boundaries, not a restriction preventing necessary caller/fixture updates within the approved feature. Files marked new are proposed additions.

| Files | Change |
| --- | --- |
| `packages/database/src/partials/message-delivery.ts` (new), `packages/database/src/partials/index.ts` | Shared versioned delivery/error/part contracts. |
| `packages/database/src/schema/message.ts` | Type the optional JSON delivery subtree; no SQL column change. |
| `packages/database/src/repositories/message/message-repository.ts` | Narrow delivery persistence/claim contract. |
| `packages/database/src/sharding/message/repository/sharded-message-repository.ts` | Atomic shard-scoped transitions and retry claims. |
| `packages/business/src/message/service.ts` and `packages/business/src/message/index.ts` | Delivery orchestration, retry validation, and authoritative window check. |
| `packages/sdk/src/lib/schemas.ts`, `packages/sdk/src/lib/exception.ts`, `packages/sdk/src/lib/util.ts`, `packages/sdk/src/lib/integration.ts` | Safe provider error detail preservation and optional runtime send progress. |
| `integrations/whatsapp/src/lib/error-mapper.ts`, `integrations/telegram/src/lib/error-mapper.ts`, and relevant Meta adapter normalizers | Preserve available provider fields without allowlisting unknown codes or rewriting unrelated clients. |
| `integrations/whatsapp/src/handlers/message/outgoing-message/index.ts` | Per-part progress/resume and correlation for regular/library/raw sends. |
| `integrations/whatsapp/src/handlers/webhook.ts` and `integrations/whatsapp/src/schema.ts` | Complete status extraction and validation. |
| `apps/worker/src/chat/handlers/send-message.ts`, `apps/worker/src/chat/handlers/send-flow-step.ts`, `apps/worker/src/chat/handlers/send-whatsapp-template.ts`, `apps/worker/src/chat/handlers/send-messenger-template.ts` | Shared tracking/error lifecycle across visible outgoing message producers. |
| `apps/worker/src/integration/handlers/message-status.ts` | Atomic per-message outcomes while preserving existing domain behavior. |
| `packages/worker-config/src/queues/chat/index.ts`, `packages/worker-config/src/queues/integration/index.ts`, and `apps/worker/src/chat/worker.ts` | Serializable attempt/status payloads and guarded dispatch through the existing worker. |
| `packages/partysocket-config/src/schemas.ts` | Typed delivery event. |
| `apps/builder/src/features/messages/actions/retry-message.action.ts` (new), `apps/builder/src/features/messages/schema/mutation.ts` | Authorized retry boundary. |
| `apps/builder/src/features/messages/schema/resource.ts` | Expose validated delivery/error state. |
| `apps/builder/src/features/messages/components/message-delivery-status.tsx` (new), `apps/builder/src/features/messages/components/message-failure-card.tsx` (new) | Advisor footer and error presentation. |
| `apps/builder/src/features/messages/components/message-item.tsx`, `apps/builder/src/features/messages/message-list.tsx` | Advisor-only controls and retry callbacks. |
| `apps/builder/src/features/messages/utils/provider-error-context.ts` (new) | Optional known-code enrichment, never a capture/display allowlist. |
| `apps/builder/src/features/chat/chat-realtime.tsx`, `apps/builder/src/features/chat/store/chat-store.ts` | Revision-aware message state and reconnect reconciliation. |
| `apps/builder/src/features/messages/components/message-input.tsx`, `apps/builder/src/features/messages/utils/messaging-window.ts`, `apps/builder/src/features/messages/actions/create-message.action.ts` | A-18 presentation and reuse of server-side window validation. |
| `apps/builder/messages/en.json`, `apps/builder/messages/es.json`, `apps/builder/messages/pt-BR.json`, `apps/builder/messages/pt-PT.json` | Status, card, generic provider error, retry-policy, and window copy. |
| Affected workspace `__tests__/` directories | Behavior, concurrency, authorization, adapter, and UI tests. |
| `docs/context/feature/message-delivery-status.md` (new), `spec/feature/15953/context.md` (new) | Implementation outcome, verification, and remaining dependency record at closure. |

## Verification

Start with targeted regression tests for each changed boundary during development. Before declaring the implementation verified, run the repository gate in this order:

1. `pnpm lint`.
2. `pnpm --filter <workspace> check-types` for each touched workspace. Expected names include `builder`, `worker`, `@chatbotx.io/database`, `@chatbotx.io/business`, `@chatbotx.io/sdk`, `@chatbotx.io/worker-config`, `@chatbotx.io/partysocket-config`, and changed integration packages.
3. `pnpm --filter <workspace> test` for affected workspaces, including existing read-receipt, send-worker, flow/template, attachment, avatar, and action regressions.
4. `pnpm --filter <workspace> test --coverage` for affected workspaces, with the repository's 80% threshold enabled.

No command in this section ran during plan preparation. The checks actually run after approval are listed in [context.md](context.md).

Required cases:

- Unknown numeric/string codes keep original messages/details, independent of catalog lookup; code `0` and exact-before-range matching remain valid.
- Local network errors lack a fabricated provider code, and identical numeric codes in different channels do not share the wrong explanation.
- Atomic transitions under concurrent workers, duplicate receipts, out-of-order events, direct-to-read events, and stale-attempt events.
- All webhook status entries, phone/BSUID recipient resolution, invalid correlation, and legacy no-correlation fallback.
- Every provider part, partial failure, retry of only unsent/failed parts, and no blind replay of accepted/uncertain outcomes.
- Double-click/automatic-retry overlap, queue failure after claim, and recovery of an abandoned claim.
- Immediate and asynchronous failures survive reload; realtime-before-create and reconnect do not lose newer state.
- Workspace authorization, wrong conversation/inbox, blocked owners, and closed/missing WhatsApp windows.
- Advisor footer/card layout and keyboard behavior; no guest-webchat/comment regression.

Use mocks or a verified disposable test target. Inspect effective test configuration before any test can write data. Do not load a persistent database or send real provider messages as a shortcut.

Visual comparison against Figma is required. Use an already authorized local instance, or request explicit service-start authorization before starting one. Record any unrun visual checks.

## Risk assessment

Overall risk: high, due to changes shared by provider dispatch, sharded persistence, retries, and realtime.

- Lost JSON updates: use atomic subtree/revision transitions, not stale object replacement.
- Duplicate customer messages: preserve part identity and accepted outcomes; combine queue identity with persisted attempt claims.
- External-send ambiguity: provider acceptance can occur before a network timeout. Local idempotency cannot guarantee exactly-once delivery without provider support.
- Unsupported historical rows: retain readable legacy errors and disable unsafe reconstruction.
- Shared SDK impact: keep new fields/hooks optional and run affected integration typechecks/tests.
- Shared UI impact: advisor controls remain opt-in; guest and comment fixtures remain regression gates.
- Incomplete A-18 interaction: keep #15954 dependency explicit and do not report the full ticket ready while the link has no destination.

## Execution and approval gates

1. Plan approval obtained; T01 confirms the approved D1-D5 resolutions and verification targets before application edits.
2. Execute the unblocked checklist in order. Ordinary local fixes, caller/fixture updates, and retries of approved verification remain within that implementation scope.
3. Stop only the dependent template-entry task if #15954 remains unavailable; continue other approved tasks.
4. Obtain separate authorization before service startup, persistent-data operations, Git mutations, real provider sends, production work, or expanding into #15954.
5. Update context documentation with actual results and blockers. Do not mark the dependent interaction or the whole ticket complete without its acceptance evidence.
