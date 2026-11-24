# Implementation context: Agent message delivery and read status

## Outcome

Implemented the unblocked #15953 scope under the approved plan. T12 remains blocked because #15954 has not supplied an approved template-send entry point. The feature is not fully accepted: the functional template link, visual/keyboard QA, and complete lint/coverage gates remain outstanding.

## Changes

- Added shared versioned delivery/error/part contracts and atomic shard-aware delivery updates.
- Preserved provider error codes, messages, and bounded safe details through SDK normalization, send workers, WhatsApp, Messenger templates, and WhatsApp status callbacks.
- Added per-part WhatsApp tracking, complete status-batch extraction, callback correlation, stale-state protection, and realtime reconciliation.
- Added workspace-authorized retry using stored message content and a compare-and-set attempt claim.
- Added advisor delivery/error UI and retry controls, localized in `en`, `es`, `pt-BR`, and `pt-PT`.
- Replaced text-based double ticks with the shared Lucide double-check icon; sent uses one check, delivered uses two gray checks, and read uses two blue checks.
- Published typed delivery updates to chat realtime after successful persistence for sends and WhatsApp receipts, so the open conversation advances without reload. Realtime enqueue failures are logged and do not fail/retry an already successful provider send.
- Added the WhatsApp 24-hour notice and matching server-side send/retry checks.
- Added `findByIdWithAttachments` to the business message boundary so the builder action does not access a repository directly.

No migration, persistent-data operation, service startup, production access, real provider send, or Git mutation occurred.

## Security and scope review

The retry action gets its workspace from the authenticated action context. `workspaceActionClient` applies membership, scheduled-deletion, and cloud owner quota/trial checks. The action loads the message by workspace, verifies outgoing-message eligibility, verifies conversation ownership/contact relationship, resolves an inbox scoped to that workspace, and validates that channel identities match before claiming or queueing. The chat worker checks blocked workspace state before dispatch. Retry input contains only message ID and creation time.

Provider error details are bounded by count, key length, and string length; detail keys suggesting credentials or personal contact data are removed. Raw provider payloads are not persisted for the delivery card.

## Verification

Passed focused runs recorded during implementation:

- Builder focused suites: 65 tests.
- Worker focused suites: 97 tests.
- Database focused suite: 51 tests.
- SDK focused suite: 8 tests.
- WhatsApp integration focused suite: 6 tests.
- Business message-service suite: 7 tests after adding coverage for attachment lookup.
- Retry action suite: 5 tests.
- Worker read-receipt suite: 15 tests, including stale `131047` after read.
- Message-item/avatar and retry-action targeted runs: 11 tests.
- Touched-workspace typechecks and focused Ultracite checks.
- `git diff --check`.

Follow-up for delivery indicators/realtime:

- Builder message-item test: 9 tests passed; builder typecheck passed.
- Worker send-message and read-receipt tests: 33 tests passed; worker typecheck passed with an 8 GB Node heap.
- Focused Ultracite check passed for the changed UI, worker, and test files.
- A command intended to target one builder test instead ran the complete builder suite: 2,627 tests passed and one unrelated native-canvas test timed out. The message-item test passed in the later correctly targeted run.
- The Figma MCP rejected further design reads because its View-seat call limit was exhausted; no visual/keyboard QA was performed.

The targeted counts are separate runs and may overlap; they are not claims about complete workspace suites.

Not passed:

- Root `pnpm lint` reported existing errors in `apps/builder/src/components/nav-main.tsx`, `workspace-sidebar-provider.tsx`, and `features/chat/chat-layout.tsx`.
- `pnpm test:coverage` could not complete because `integrations/tiktok` does not have `@vitest/coverage-v8`; the root run also reported coverage-threshold failures. Thresholds were not bypassed.
- Visual and keyboard QA against Figma was not run. No local service was started.

## Remaining work

- T12: integrate the working template-entry destination after #15954 supplies it; do not implement the form here.
- Complete visual and keyboard checks against A-17, A-18, and A-19 on an authorized local instance.
- Confirm whether the footer time should remain the message creation time (`createdAt`) or use a persisted provider-send timestamp; current UI still uses `createdAt`.
- Resolve unrelated lint failures and install/restore the missing TikTok coverage provider before repeating the full quality gate.
- Keep full ticket acceptance blocked until the remaining checks and #15954 dependency are resolved.

## Scope correction: every channel uses one shared pipeline

The initial D4 decision limited new per-message receipt integrations to WhatsApp.
The user rejected that reading: the indicators must apply to every channel, not
as per-channel features. The implementation was refactored accordingly.

**One mechanism, channel-agnostic.** `handleMessageStatus` no longer gates the
delivery transition on `inbox.channel === "whatsapp"` and no longer has a
channel-specific branch per provider. It resolves the message in this order:

1. **Delivery correlation** (`cx1:<messageId>:<createdAt>:<attemptId>:<partId>`).
   The send worker stamps the same token for every channel, so a receipt is
   attributed without trusting a provider-specific recipient identity. The
   message, attempt, part, inbox, and conversation are all verified.
2. **Provider message id** looked up inside the resolved conversation, when the
   channel's webhook carries the recipient identity instead.

From there every channel shares the same rules: monotonic part advancement,
aggregate status, compare-and-set on attempt+revision, and a realtime broadcast
only after the write succeeds. Receipt errors are normalized generically
(`toReceiptError`), so a fully-formed sanitized error is preserved verbatim and
an unlisted code is never hidden. The previous `api-message-status.ts` special
case was removed because the shared path now covers it.

**Per-channel state, as of this iteration:**

| Channel | Sent | Delivered | Read |
| --- | --- | --- | --- |
| WhatsApp | yes (Cloud API id) | yes (status webhook, per part) | yes (status webhook) |
| Instagram (both variants) | yes | not inferred | yes (`read.mid`, per part, CAS) |
| API | yes | yes (`callbackData` correlation) | yes (`callbackData` correlation) |
| Webchat | yes (publication accepted) | yes (client receipt, capability) | yes (visible + open widget, capability) |
| Zalo | yes | yes (`user_received_message`, per `msg_ids`) | yes (`user_seen_message`) |
| Messenger | yes | yes (`message_deliveries` mids) | not implemented (Meta sends a watermark, not message ids) |
| Telegram | yes | not offered by the Bot API | not offered by the Bot API |
| TikTok | yes | no delivery event processed | no read event processed |

Telegram is correct with a single check: its Bot API has no delivery or read
update type, so showing two checks would fabricate a receipt. Messenger needs
`message_deliveries`/`message_reads` ids rather than the watermark; the watermark
is a time cursor and the local `createdAt` is not a provider send timestamp, so
matching on it was deliberately not done.

**Webchat receipts** are limited to sessions that received a server-minted,
HMAC-signed receipt capability (180-day TTL). Sessions restored from legacy or
URL-supplied ids keep working but cannot acknowledge, because their provenance
cannot be proven with the current guest token. Each acknowledgement carries the
`attemptId` it observed and the worker rejects a mismatched attempt, so a late
receipt cannot mark a newer retry as read. `read` requires the message to be
observed in the viewport with the widget open and the document visible; it means
observed visibility, not proof that a person read it.

## Verification of the unified pipeline

- Worker: `read-receipts`, `send-message-handler`, `instagram-individual-read`,
  `instagram-flow-read` — 51 tests passed.
- Builder: webchat receipt attempt/record/route/capability and API delivery
  status — 34 tests passed.
- Zalo: full suite — 38 tests passed.
- API integration: 4 tests passed.
- Typechecks passed for builder, worker (8 GB heap), database, worker-config and
  the API, Instagram, Instagram-Facebook and Zalo integrations.
- Added coverage proving the transition is channel-agnostic (a Messenger read
  receipt and an API failure with an unlisted string code).

Known gaps recorded, not silently accepted: Messenger read per message (Meta sends
only a watermark), TikTok delivery/read, Zalo webhook signature verification
(currently disabled in the integration, so those receipts are accepted on the
same trust level as the existing Zalo events), and a bounded-retry receipt queue
that retains unmatched Instagram receipts for later reconciliation.

Messenger delivery now subscribes to `message_deliveries` and reports each `mid`
to the shared pipeline. Pages connected before this change keep their previous
subscription until the next reconnect, because Meta stores subscribed fields per
page app installation.



## How to test (client-facing copy lives in Redmine #15953)

1. Open a conversation from the inbox and send a message. A single gray check
   appears next to the time: `Enviado`.
2. When the channel reports delivery, it becomes two gray checks: `Sin leer`.
3. When the channel reports a read, it becomes two blue checks with blue text:
   `Leído`. The state never moves backwards.
4. Customer messages show only the time.
5. To test a failure, send to a destination the channel rejects: a red alert and
   `Sin enviar` with `Reintentar` appear. The alert opens the failure card with
   reason, explanation, what to do, and the provider code when supplied.
6. Webchat receipts require a new guest session: test in a private window or
   clear `x-conversation-id:<workspaceId>:<webchatId>` from localStorage.
7. Channel expectations: WhatsApp, Webchat and Zalo report sent/delivered/read;
   Instagram reports sent and read; Messenger reports sent and delivered; API
   reports whatever the connected system sends; Telegram reports sent only.

The client-facing version of these steps, including why Telegram shows a single
check, was published in the Redmine issue on 2026-11-24 in the
`Como Probar` field and as a public note.
