# Specification: Agent message delivery and read status

## Ticket

- URL: https://redmine.fibrazo.com.co/issues/15953
- Subject: ChatBotX: Agente - Estados de entrega y lectura de los mensajes
- Tracker: Feature
- Priority: Normal
- Related ticket: https://redmine.fibrazo.com.co/issues/15954
- Goal: Let the advisor see whether an outgoing message was sent, delivered, read, or failed, inspect the failure reason, and retry when appropriate.
- Review date: 2026-11-24

## Approval status

The user approved the implementation plan and its D1-D5 resolutions. The user also clarified that every received provider error must be visible, whether or not its code appears in the ticket. Implementation outcomes and remaining blockers are recorded in `context.md`.

The implementation plan is approved. This approval did not authorize service startup, persistent-data operations, production access, real provider sends, or Git mutations.

Follow-up clarification: the user requires the message-state indicators across
all channels, not only WhatsApp. This supersedes the earlier D4 restriction on
new delivery/read integrations. A delivery or read state must still be based on
an actual channel signal; unsupported states remain an explicit acceptance
blocker rather than being fabricated.

## Problem

The advisor needs a visible status below each outgoing message. Failed messages need the actual WhatsApp error code, an explanation, a suggested action, and a retry control.

The current application receives WhatsApp delivery and read notifications, but the advisor UI does not display a persisted delivery state for each message. Immediate send errors and later delivery failures also follow different paths. The existing 24-hour composer restriction does not match the supplied design.

## Sources

- Ticket #15953 defines the behavior, acceptance criteria, and failure-code catalog in section 5.
- [Figma section 9](https://www.figma.com/design/YkSeUiRk5ZobmfgG90EP31/Chatbotx?node-id=327-1524) and the user's close-up screenshots define the visual reference.
  - A-17, node `327:1525`: message states and failure card for `131056`.
  - A-18, node `331:1596`: expired conversation window, code `131047`.
  - A-19, node `331:2355`: undeliverable message, code `131026`.
- Ticket #15954 owns the template-send form and the subsequent reopening experience.
- [Meta error codes](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes) documents error meaning and provider guidance.
- [Meta service messages and customer service windows](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages) documents when free-form messages are allowed.

The ticket and design contain conflicts with provider behavior. This draft records them as open decisions instead of silently changing the requested behavior.

## Current implementation

The following findings are confirmed by source inspection. Runtime behavior has not been tested in this investigation.

| Area | Current behavior and evidence |
| --- | --- |
| Message rendering | `apps/builder/src/features/messages/components/message-item.tsx` has a timestamp in the container's `title` and a side tooltip for `sendError`. It has no visible time/status footer or manual retry callback. |
| Shared rendering | The same `MessageItem` is used by the advisor inbox and guest webchat. It also renders comments. Advisor-only delivery controls must not leak into those other contexts. |
| Message storage | `packages/database/src/schema/message.ts` has `sourceId`, plain-text `sendError`, and JSON `contentAttributes`, but no dedicated delivery-state field. Message access is shard-aware through `createMessageRepository`. The storage representation is not decided in this specification. |
| Send path | `apps/builder/src/features/messages/actions/create-message.action.ts` persists the outgoing message, queues its realtime creation event, and queues the channel send. Queueing a message and the provider accepting it are separate events. |
| Immediate failure | `apps/worker/src/chat/handlers/send-message.ts` stores the parsed error message, truncated to 500 characters, and broadcasts `messageFailed`. It does not retain the structured provider error on the message. Successful automatic retries clear the error. |
| Status ingestion | `integrations/whatsapp/src/handlers/webhook.ts` queues `delivered`, `read`, and `failed`; it does not queue `sent`. |
| Webhook batches | The installed `whatsapp-api-js` version is `6.2.1`. Its `post()` implementation reads `entry[0].changes[0]` and `statuses[0]`. The local wrapper captures one result. Additional status entries in a batch are not dispatched through this path. |
| Status handling | `apps/worker/src/integration/handlers/message-status.ts` resolves a message by provider ID and emits domain events. A read receipt updates conversation/contact-inbox `contactLastReadAt`, not a delivery state on the individual message. |
| Asynchronous failure | The status handler and `apps/worker/src/events/message/listener.ts` emit/process failure events, but do not persist and broadcast the individual message failure through the immediate-send-error path. |
| Realtime | `packages/partysocket-config/src/schemas.ts` and `apps/builder/src/features/chat/chat-realtime.tsx` support plain message failures but have no per-message delivery/read update event. |
| Multi-part sends | `integrations/whatsapp/src/handlers/message/outgoing-message/index.ts` can send text and attachments as multiple provider messages. The worker persists only the first returned provider ID as `sourceId`. |
| Window restriction | `apps/builder/src/features/messages/components/message-input.tsx` already checks the channel window using `lastIncomingMessageAt` and a boundary timer. An expired WhatsApp window replaces the composer with a neutral notice, without the yellow design or template link. An absent timestamp currently does not close the window. |
| Server-side window check | Saved replies in `create-message.action.ts` check window expiry server-side. The normal `createMessage` path has no equivalent check. |
| Existing translations | `actions.retry` exists in `apps/builder/messages/es.json`. Its `messages.messagingWindowClosed` value currently contains mixed-language text. The repository currently has `en`, `es`, `pt-BR`, and `pt-PT` message files. |

## Functional requirements

### Message states

For outgoing messages within the approved channel scope, show a footer below the bubble, aligned to its trailing edge:

| Provider outcome | Spanish label | Visual |
| --- | --- | --- |
| Sent | `Enviado` | One gray check mark |
| Delivered, not yet read | `Sin leer` | Two gray check marks |
| Read | `Leído` | Two blue check marks and blue status text |
| Failed | `Sin enviar` | Red warning icon, red status text, and an outlined `Reintentar` button, subject to decision D2 |

- The footer includes the message time. The time remains visually secondary.
- Successful delivery states only advance: sent, then delivered, then read. A late or duplicate lower-rank status must not downgrade a message already marked read.
- A read event can arrive without the UI having observed the intermediate states. It must still produce the read state.
- Customer messages display their time without outgoing check marks, delivery labels, failure cards, or retry controls.
- The examples include bot messages. Do not restrict outgoing statuses to manually typed advisor messages without an approved scope change.
- Persisted state must survive reloading the conversation. Realtime updates must produce the same result as loading the saved message.
- A queued message must not be presented as confirmed delivered or read.
- Channel scope and the result of partially delivered multi-part messages remain open under D4 and D5.

### Failed message and failure card

For a failed outgoing message:

- Keep the normal outgoing bubble appearance. In the supplied design it stays green; failure does not turn the bubble red.
- Place the time, warning icon, `Sin enviar`, and retry button below the bubble.
- Opening the warning displays an anchored card above the icon, with an arrow pointing to it. This is not a modal.
- Match the white background, rounded border, shadow, and compact spacing in A-17/A-19.
- The reference card is approximately 320 by 229 design pixels. Text must remain readable without clipping when the viewport or translated content requires a different size.
- The card contains, in order:
  1. Small red uppercase heading: `MOTIVO DEL FALLO`.
  2. Emphasized reason.
  3. Explanation.
  4. Suggested action introduced by `Qué hacer:`.
  5. Divider.
  6. `Código de WhatsApp:` followed by the actual received code.
- The warning must be keyboard-operable; the card must remain within the visible chat area.
- Handle immediate API rejection and later webhook failure consistently.
- Retain the provider code and available error text/details as structured data. Do not infer the code solely from a truncated display string.
- Show the actual provider message and available safe details for known and unknown errors. A generic label must not replace a description that the provider returned.
- Use a translated fallback only for information the provider did not supply. Do not claim a specific cause that the provider did not report.
- Use a provider-specific code label: `Código de WhatsApp:` applies to WhatsApp, not to Telegram or other providers.
- Do not expose credentials or dump raw provider payloads into the card.

Reference copy for A-17:

> MOTIVO DEL FALLO
>
> Demasiados mensajes seguidos al mismo cliente
>
> WhatsApp limita cuántos mensajes se pueden enviar a un mismo cliente en poco tiempo.
>
> Qué hacer: espera un momento y toca Reintentar.
>
> Código de WhatsApp: 131056

Reference copy for A-19:

> MOTIVO DEL FALLO
>
> El mensaje no se pudo entregar
>
> El número del cliente puede no tener WhatsApp, no haber aceptado los nuevos términos o usar una versión antigua de la aplicación.
>
> Qué hacer: pídele al cliente, por otro canal, que lo confirme y actualice WhatsApp.
>
> Código de WhatsApp: 131026

### Coverage of all received errors

Error capture, persistence, realtime notification, and display must accept every received error in the supported message-send path. They must not depend on a code being listed in the ticket or recognized by a local catalog.

- Preserve the provider/channel identity, actual code when supplied, original message, and available safe details.
- Treat numeric or string codes outside the catalog as valid error information. A newly returned code must be visible without releasing a catalog update.
- Use known-code mappings only to add translated context and suggested actions. A mapping must not hide or replace the original provider error.
- Keep provider namespaces separate. A WhatsApp code must not select an explanation for another channel.
- Distinguish local/transport failures from provider rejections. For a timeout or network failure without a provider response, show the communication error without inventing a provider code.
- Do not present the SDK's internal unknown-error sentinel as a code returned by the provider.
- Error visibility and retry permission are separate concerns. An error remains visible even when retry is unavailable.

### Known-code enrichment

The WhatsApp catalog adds explanations/actions for all entries in ticket #15953 section 5, not only the three illustrated errors. This list is not an allowlist of supported failures:

- Sending limits: `4`, `80007`, `130429`, `131048`, `131056`, `131064`, `133016`.
- Delivery: `130403`, `130472`, `131021`, `131026`, `131047`, `131049`, `131050`, `131051`, `131052`, `131053`.
- Templates: `131063`, `132000`, `132001`, `132005`, `132007`, `132012`, `132015`, `132016`, `132068`, `132069`, `2388019`.
- Account and number: `33`, `368`, `130497`, `131031`, `131037`, `131042`, `131045`, `131057`, `133000`, `133004`, `133005`, `133006`, `133008`, `133009`, `133010`, `133015`, `134011`, `2494100`.
- Authorization and general errors: `0`, `1`, `2`, `3`, `10`, `100`, `190`, `200`, the `200-299` range, `131000`, `131005`, `131008`, `131009`, `131016`, `135000`.

Use the ticket's reason and suggested action as the requested copy, except where a conflict is explicitly awaiting resolution. The tables do not supply a separate explanation for every code; additional explanatory copy must be reviewed against Meta's documented meaning before final approval.

An exact code match takes precedence over a range match, including the explicit entry for `200`. Code `0` is valid and must not be treated as missing.

The meaning and action for `130403` are unresolved under D1. Code `131047` uses the composer notice described below instead of the floating failure card.

### Manual retry

- `Reintentar` re-sends the failed message content, including its attachments and required channel context.
- A second failure leaves the message visibly failed with the latest applicable reason.
- A successful retry can advance through the normal delivery/read states.
- Prevent duplicate sends caused by repeated clicks or overlap with automatic queue retries.
- Correlate status events with the applicable provider message and send attempt. A late event from an older attempt must not overwrite the state of a newer attempt.
- Preserve tenant/workspace authorization and the conversation's actual recipient/inbox.
- The plan must specify whether a retry updates the existing visual message or creates a separate attempt entry. This ticket does not settle that representation.
- Error-specific retry restrictions are unresolved under D2.

### Expired WhatsApp customer service window

Use A-18 for code `131047` and for the known expiry of the WhatsApp messaging window:

- Replace the editable composer with a pale-yellow notice with an amber border and rounded corners.
- Show the exact Spanish reference text:

  > La conversación se cerró luego de 24 horas del último mensaje del usuario. Haz clic aquí para reabrirla con una plantilla de WhatsApp.

- Emphasize and underline `Haz clic aquí`.
- The screenshot keeps the WhatsApp channel indicator and attenuated composer tools. Those tools must not allow a free-form send.
- Do not show the floating failure-reason card for `131047`.
- The window is associated with the selected WhatsApp inbox and the customer's last incoming interaction. Advisor/bot sends must not reset it.
- Recheck the restriction server-side for normal sends and retries; the composer is not an authorization boundary.
- The implementation must account for expiry while the chat remains open and for a later customer response restoring the permitted window.
- A stale `131047` event must not close a window reopened by a newer customer interaction.
- Define safe behavior for a missing or invalid last-incoming timestamp in the plan.
- The destination of the template link is unresolved under D3. The template form itself is outside this ticket.

## Acceptance criteria

The first eight criteria trace the ticket's acceptance criteria. Checkboxes remain unchecked pending the complete evidence listed in `context.md`; focused automated checks do not replace visual QA or the blocked #15954 integration.

- [ ] AC1: A newly sent outgoing message displays `Enviado` with one gray check mark.
- [ ] AC2: A delivery notification changes that message to `Sin leer` with two gray check marks.
- [ ] AC3: A read notification changes that message to `Leído` with two blue check marks and blue status text.
- [ ] AC4: A message already marked read does not regress after a late or duplicate lower-rank event.
- [ ] AC5: Customer messages display only their time, without outgoing status controls.
- [ ] AC6: A rejected message displays the red warning, `Sin enviar`, and the retry control according to the approved D2 policy.
- [ ] AC7: The failure card displays the reason, explanation, suggested action, actual provider code when supplied, and the original provider message/safe details. Known WhatsApp errors also receive the approved catalog context.
- [ ] AC8: Retry sends the failed content again; another failure leaves it `Sin enviar`.

The following criteria cover the design and the correctness gaps found in the current flow. They are proposed additions for specification approval:

- [ ] AC9: Footer placement, icons, colors, retry styling, and failure-card layout match A-17/A-19 and the supplied close-up screenshots.
- [ ] AC10: An expired WhatsApp window displays the yellow A-18 notice and prevents free-form sends through both the UI and the normal send/retry server boundary.
- [ ] AC11: A `131047` failure uses the composer notice without the floating error card. A newer customer response can restore the valid window.
- [ ] AC12: Immediate API errors and asynchronous delivery failures produce the applicable failed message state in the open chat and after reload.
- [ ] AC13: All applicable status entries in a webhook batch are processed, including events that arrive out of order or more than once.
- [ ] AC14: Repeated retry clicks and overlap with automatic retries do not dispatch duplicate attempts.
- [ ] AC15: Multi-part messages follow the approved D5 outcome rules and retain correlation for every provider ID that affects that outcome.
- [ ] AC16: Every received error is captured, persisted, and displayed regardless of catalog membership. Known codes receive additional context; unlisted codes retain their actual value and original provider message/details without being reduced to a generic unknown-error label.
- [ ] AC17: Status/error updates and retries cannot read or modify messages from another workspace.
- [ ] AC18: The guest webchat, comment rendering, and channels outside the approved scope retain their existing behavior.
- [ ] AC19: The failure card and retry control are usable by keyboard, and their content is not clipped by the chat viewport.
- [ ] AC20: Switching conversations does not apply a status, error, or expired-window notice to the wrong conversation/inbox.
- [ ] AC21: Local/transport failures without a provider response display the available communication error without fabricating a provider code; missing descriptions have a translated fallback.

## Open decisions

### D1: Incorrect meaning of code 130403

The ticket says the customer blocked the business. Meta documents the opposite: the business blocked the user, and the business must unblock that user.

Proposed resolution, not yet approved: use Meta's documented reason and action, and record the correction in the ticket before approving the catalog copy.

### D2: Retry availability by error code

The generic acceptance criteria require a retry button for failures, but the catalog explicitly says not to retry errors such as `130403` and `131050`. Code `131049` also calls for waiting before another attempt.

Decide which errors permit immediate retry, require waiting or corrective action, or have a hidden/disabled retry control. The original A-17/A-19 retry layout remains the reference where retry is available.

### D3: Template-link behavior before 15954

The yellow notice belongs to this ticket's A-18, while its template-send form belongs to #15954.

Decide whether an existing approved entry point can handle the link or whether this part must be coordinated with #15954. Do not ship an active-looking link with no defined behavior or silently include the new form in this scope.

### D4: Supported channels

The user confirmed provider errors are not limited to the WhatsApp catalog. All errors reaching the shared message-send path must remain visible with their actual provider identity and content.

The remaining decision is the rollout scope for delivery/read receipts, which differs from error coverage. The proposed scope in `plan.md` adds per-message WhatsApp receipts and keeps other channels limited to the outcomes their current adapters actually report. Do not fabricate delivered/read states.

### D5: Multi-part messages and partial failures

One stored message can produce separate WhatsApp text and attachment messages. The current first-ID-only correlation cannot describe all their outcomes.

Decide how the UI summarizes mixed results and whether retry sends only failed parts or the whole logical message. Re-sending already delivered parts can duplicate content for the customer.

### Related-ticket conflict: Sending a template does not itself reopen free-form messaging

Ticket #15954 requires the composer to become editable immediately after a template is sent. Meta documents a customer service window opened/reset by a user message or call, not by the business sending a template.

Record and resolve that conflict when specifying #15954. This ticket must not reset `lastIncomingMessageAt` or bypass the provider restriction to simulate reopening.

## Scope limits

- Do not implement the #15954 template form, origin/template selectors, assignment/name fields, or session separator in this ticket.
- Do not redesign the inbox list, contact sidebar, chat header, message content, or unrelated composer tools.
- Do not add a new channel type or change unrelated integrations.
- Preserve existing analytics, flow callbacks, and automatic retry behavior except for changes explicitly required by the approved status/retry design.
- Do not perform an unrelated migration of legacy direct-database callers.
- Historical messages may lack delivery/error metadata. Define a compatible display fallback without inventing provider confirmation.
- Storage fields, schema changes, API shape, and the retry-attempt representation belong in the implementation plan. No storage design is approved here.
- Running migrations against persistent databases, sending real WhatsApp messages, and operating production require explicit authorization for the target.

## Verification requirements

After specification and implementation-plan approval:

- Cover per-message progression, direct-to-read events, duplicates, and out-of-order events.
- Cover immediate rejection, delayed failure, unlisted numeric/string codes with original messages/details, code `0`, and exact-code precedence over the `200-299` range.
- Cover Telegram/Meta provider namespaces and transport failures without a provider code. Catalog lookup must never decide whether a received error is stored or displayed.
- Cover all status entries in batched webhooks and matching by inbox/provider identity.
- Cover retry success, repeated failure, repeated clicks, automatic/manual overlap, old-attempt events, and the approved partial-send policy.
- Cover persistence after reload and realtime changes without reloading.
- Cover an open window, expiry while the page stays open, a missing timestamp, a customer response, and a stale `131047`.
- Cover workspace scoping, switching conversations, guest webchat, and comment regressions.
- Compare the advisor UI against A-17, A-18, and A-19, including keyboard use and narrow chat widths.
- Use mocks or a verified isolated test environment. Do not use live customers or production data.

Relevant existing tests include `apps/worker/__tests__/read-receipts.test.ts`, `apps/worker/__tests__/send-message-handler.test.ts`, `apps/builder/__tests__/create-message-action.test.ts`, `apps/builder/__tests__/message-item-attachments.test.tsx`, and `apps/builder/__tests__/message-item-avatar.test.tsx`. These are regression starting points, not evidence that this feature is already covered.

The implementation gate is `pnpm lint`, touched-workspace `check-types`, affected tests, and coverage at the repository's 80% threshold without bypassing it. No runtime checks were run to create this draft.

## Skills and rules

Use the following skills when preparing the plan or implementing the corresponding layer:

- `builder-ui-i18n` and `modern-web-guidance` for the footer, failure card, composer notice, accessibility, and translations.
- `integration-channel` for WhatsApp send/status handling.
- `business-data-access` for service/repository boundaries.
- `drizzle-database` if the plan changes schema or queries.
- `worker-development` and `reliability-concurrency` for status processing, retries, ordering, and idempotency.
- `security-review` for webhook input, error exposure, workspace scoping, and retry authorization.
- `testing-workflow` and `turborepo-workflow` for verification.
- `human-writing` for SDD artifacts and context documentation.

Follow `AGENTS.md`, `apps/builder/AGENTS.md`, `spec/README.md`, and these rules:

- `.agents/rules/data-access.md`: new data access uses services/repositories, with shard-aware message operations and workspace scoping.
- `.agents/rules/no-dynamic-import.md`: no dynamic production imports in tsdown-built workspaces.
- `.agents/rules/git.md`: no staging, commits, branch changes, or pushes without explicit Git authorization.
- `.agents/rules/human-writing.md`: SDD artifacts and documentation are in English; UI reference copy may retain its original Spanish.

All new user-facing strings use translations. Reuse existing keys where their meaning matches; account for the repository's current locales. Do not hardcode the Spanish screenshot copy in React components.

## Settings and flags

No new environment variables or feature flags are requested by the ticket. Any need for a rollout flag or channel capability configuration must be explained in the plan before implementation.

## Documentation to update at implementation closure

- Create `docs/context/feature/message-delivery-status.md` to document the approved state rules, error catalog, retry policy, window behavior, provider correlation, and #15954 boundary.
- Write `spec/feature/15953/context.md` with changed files, checks actually run, deviations, and remaining dependencies.

These deliverables are tracked in `task.md` and recorded in `context.md`.

## Next approval gate

Implementation is complete for the unblocked scope. See `context.md` for verification results and the #15954 dependency.

## D6: Telegram has no delivery or read signal for bots

Record of the verified provider limitation, because the ticket asks for every
sent message to show delivery and read state.

- Telegram's `Update` object has no delivery or read field. A bot receives
  `message`, `edited_message`, `channel_post`, `business_message`,
  `callback_query`, `message_reaction`, `poll` and similar updates only.
- Delivery status for a bot message is limited to the accepted `Message` object
  returned by the send call. That confirms the server received it, which is the
  single gray check already shown.
- Telegram has no "delivered but unread" state at all, in any mode. Clients move
  from one check to two.
- Read status (`✓✓`) is delivered to the sending *account* as
  `updateReadHistoryOutbox`. Bots are not a session and never receive it.
- Telegram Business connections do not change this: they allow a bot to act as
  the account, but still provide no read updates.

Consequence: the ticket's four states cannot all be produced for a bot-based
Telegram channel. The implementation shows the states each channel actually
confirms, and does not fabricate receipts.

Decision required from the product owner: to show `✓✓` in Telegram, the channel
must send from a user account over MTProto. That changes the sender identity
(the customer sees a person, in a different chat thread) and carries Telegram
terms-of-service risk for automated accounts. Until that decision is taken, the
Telegram channel shows `Enviado` only.

**Decision recorded (2026-11-24):** Telegram stays on the bot integration.
ChatbotX accepts that the Telegram channel shows `Enviado` only, because its
Bot API provides no delivery or read update. This is a channel limit, not an
open implementation task. Every other channel shows the states its provider
reports, through the shared pipeline.

## Implementation record: message-state indicators

The footer below each outgoing bubble shows time plus state, and the state only
advances. It is rendered only in the advisor inbox; the guest webchat and comment
threads keep their previous behavior.

| State | Visual | What produces it |
| --- | --- | --- |
| Enviado | one gray check | the provider accepted the send and returned an id |
| Sin leer | two gray checks | a delivery signal correlated to that message part |
| Leído | two blue checks and blue text | a read signal correlated to that message part |
| Sin enviar | red alert, red label, Reintentar | a recorded failure with its description and code when supplied |

Delivery state is persisted per message as a versioned record with an attempt id,
a revision, and per-part outcomes. One shared pipeline applies it to every
channel: it resolves the message by the send correlation
(`cx1:<messageId>:<createdAt>:<attemptId>:<partId>`) or by the provider message id
inside the resolved conversation, verifies workspace, inbox, conversation,
contact inbox, outgoing type, attempt, and part, advances parts monotonically,
writes with compare-and-set, and publishes realtime only after the write
succeeds. There is no per-channel branch deciding whether a state may be stored.

Channel support in this iteration, based only on real signals:

| Channel | Enviado | Sin leer | Leído |
| --- | --- | --- | --- |
| WhatsApp | yes | yes (status webhook, per part) | yes (status webhook) |
| Instagram (both variants) | yes | not reported by the provider | yes (`read.mid`) |
| API | yes | yes (callback correlation) | yes (callback correlation) |
| Webchat | yes | yes (client receipt) | yes (observed visibility) |
| Zalo | yes | yes (`user_received_message`) | yes (`user_seen_message`) |
| Messenger | yes | yes (`message_deliveries` mids) | not reported as message ids |
| Telegram | yes | not offered by the Bot API | not offered for bots |
| TikTok | yes | no delivery event processed | no read event processed |

Webchat receipts require a server-minted, signed capability and are bound to the
observed attempt id, so a delayed acknowledgement cannot mark a newer retry as
read. `Leído` there means the message was visible with the widget open and the
document visible: observed visibility, not proof that a person read it. Sessions
restored from legacy or URL-supplied ids keep working but cannot acknowledge.

### Why Telegram shows a single check

Telegram does have check marks in its clients: one for sent and two for read.
The distinction that matters is who receives them. Those marks are an event sent
to the account that sent the message (`updateReadHistoryOutbox`). ChatbotX sends
through a bot, and the Bot API has no delivery or read update for bots: its
`Update` type exposes messages, edits, posts, business messages, callbacks,
reactions, polls and similar events, but nothing about delivery or reading.

Telegram also has no "delivered but unread" state in any mode: clients move from
one check to two. That intermediate state exists only in WhatsApp, where the
Cloud API is bound to the business number and reports delivery and read per
message.

Telegram Business does not change this: it lets a bot act on behalf of the
account, but still provides no read update.

Consequences recorded here: the Telegram channel shows `Enviado`, with a single
gray check, and does not claim delivery or reading. To show `✓✓` in Telegram the
channel would have to send from a user account over MTProto, which changes the
sender identity the customer sees and carries terms-of-service risk for automated
accounts. That is a product decision, recorded in D6, not a pending code task.



