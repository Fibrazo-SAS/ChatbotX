# Message delivery status

## Scope

Ticket #15953 adds persisted outgoing-message delivery state, provider-error details, eligible retries, WhatsApp receipts, and the expired-window notice. Delivery/read receipts are added for WhatsApp. Errors received by the shared outgoing send path are retained for supported channels. No new table or migration is required; delivery metadata lives under `Message.contentAttributes.delivery`.

The full template-entry link remains blocked on the #15954 template-send entry point. This change does not implement that form or claim that sending a business template reopens the customer service window.

## Delivery and error handling

Each tracked send has an attempt/revision and per-part outcomes. The UI displays sent, delivered, read, failed, and in-progress states only when supported by persisted provider or worker outcomes. WhatsApp parts retain their provider message IDs and status correlation. A confirmed accepted/delivered/read part is not retried as a failed part; ambiguous outcomes are not treated as confirmed rejection.

Provider errors keep the channel/source, code when supplied, original message, and bounded safe details. Unknown codes follow the same persistence and display path as catalogued codes. The WhatsApp catalog adds context without replacing provider text. Local or transport failures do not receive invented provider codes. Sensitive detail keys and structured values are filtered before persistence.

The retry server action accepts message identity only. It reloads the message and attachments from the shard-aware business service, checks workspace/conversation/contact-inbox/inbox relationships and eligibility, then claims one attempt before queueing the existing send worker. `workspaceActionClient` applies membership, scheduled-deletion, and cloud owner quota/trial gates; the existing chat worker applies its blocked-workspace guard before dispatch.

## WhatsApp window

The composer and retry action use the same 24-hour expiry rule. Missing or invalid last-incoming timestamps are treated as closed. A later incoming customer message can reopen the window; an old `131047` receipt cannot regress a confirmed read/delivered message. The notice disables free-form composer tools. The “Haz clic aquí” destination is not wired until #15954 provides an approved entry point.

## Verification and limits

Focused regressions passed for builder, worker, database, business, SDK, and WhatsApp integration, including the retry action and stale WhatsApp failure receipt. Touched-workspace typechecks, focused Ultracite checks, and `git diff --check` passed.

The full root lint command reports unrelated existing issues in `apps/builder/src/components/nav-main.tsx`, `workspace-sidebar-provider.tsx`, and `features/chat/chat-layout.tsx`. Coverage did not pass: `integrations/tiktok` lacks `@vitest/coverage-v8`, and the root run reported threshold failures. No service was started, so visual and keyboard comparison against A-17/A-18/A-19 remains unperformed. See `spec/feature/15953/context.md` for the recorded commands, counts, and blockers.

## One delivery pipeline for every channel

Per-message delivery state is not a WhatsApp-only feature. `handleMessageStatus`
resolves a receipt either through the send correlation
(`cx1:<messageId>:<createdAt>:<attemptId>:<partId>`, stamped by the worker on
every channel) or through the provider message id inside the resolved
conversation. Both routes verify workspace, inbox, conversation, contact inbox,
outgoing type, attempt, and part before writing.

Every channel then shares the same rules: monotonic part advancement, aggregate
status, compare-and-set on attempt plus revision, and a realtime broadcast only
after the write succeeds. A channel without a specific integration branch needs
no new code to report a state.

Channel support is limited by what each provider actually sends:

| Channel | Sent | Delivered | Read |
| --- | --- | --- | --- |
| WhatsApp | yes | yes (status webhook, per part) | yes |
| Instagram (both variants) | yes | not reported by the provider | yes (`read.mid`) |
| API | yes | yes (callback correlation) | yes (callback correlation) |
| Webchat | yes | yes (client receipt) | yes (observed visibility) |
| Zalo | yes | yes (`user_received_message`) | yes (`user_seen_message`) |
| Messenger | yes | yes (`message_deliveries` mids) | not reported as message ids |
| Telegram | yes | not offered by the Bot API | not offered for bots |
| TikTok | yes | no delivery event processed | no read event processed |

Telegram deserves an explicit note, recorded as D6 in
`spec/feature/15953/spec.md`: its API exposes no delivery or read update for
bots, and Telegram has no delivered-but-unread state at all. Read receipts go to
the sending account session, not to a bot. Showing two checks there requires
sending from a user account over MTProto, which changes the sender identity.

Webchat receipts are restricted to sessions holding a server-minted, signed
receipt capability. A receipt carries the observed `attemptId` and is rejected
when the persisted attempt differs, so a delayed acknowledgement cannot mark a
newer retry as read. `read` means the message was visible with the widget open
and the document visible; it is observed visibility, not proof a person read it.
Sessions restored from legacy or URL-supplied ids keep working but cannot
acknowledge until their provenance can be proven.

Known gaps, recorded rather than hidden: Messenger read per message, TikTok
delivery/read, Zalo webhook signature verification (disabled before this work),
and pages connected before this change needing a reconnect to receive
`message_deliveries`.
