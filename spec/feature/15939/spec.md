# Specification: Attention menu, postpone a chat for 1, 4, 8, or 12 hours

## Ticket and status

- Ticket: https://redmine.fibrazo.com.co/issues/15939
- Tracker: Feature
- Priority: Normal
- Fixed version: 2026/11/24 - 2026/12/07
- Design: [Figma «Chatbotx», section 12](https://www.figma.com/design/YkSeUiRk5ZobmfgG90EP31/Chatbotx?node-id=490-27990)
- Related work: #15947 (take a chat) and #15945 (transfer a chat to a specific advisor).
- Conflict with the ticket text:
  - The requirements say «Liberar chat», «Asignar usuario a cola de atención», and «Fijar conversación» do not change.
  - In this repository, «Liberar chat» and «Asignar usuario a cola de atención» do not exist yet. Only «Tomar chat» (#15947) and «Transferir a un asesor» (#15945) are present.
  - «Fijar conversación» maps to the existing follow-up action, whose current label is «Marcar para seguimiento».
  - Decision: implement «Liberar chat» and «Asignar usuario a cola de atención» as part of this ticket so acceptance criterion 1 can pass. Do not rename the follow-up action.
- Approval: the user approved the full scope on 2026-11-25 ("Alcance completo (Recomendado)"): spec + plan, implementation, generated migration, tests, and verification.

## Problem and goal

The advisor needs one «Atención» menu to manage a chat: take it, release it, transfer it to an advisor, assign it to an attention queue, postpone it, mark it unread, or pin it. Postpone must offer exactly four durations (1, 4, 8, and 12 hours), remove the chat from the advisor's inbox immediately, and return it to that inbox when the chosen time elapses, with a top-right notice that shows the return time in 24-hour format.

The ticket's new behavior is postpone. The menu must also contain the actions that the ticket lists as existing but that are missing in this source.

## Current implementation (confirmed by source inspection)

| Area | Current behavior |
| --- | --- |
| Attention menu | `ConversationAction` renders «Atención» with «Tomar chat» and «Transferir a un asesor». It has no release, queue assignment, or postpone items. |
| Take | `TakeChatAction` + `takeConversationAction` are conversation-scoped and conditional on the expected assignment. |
| Transfer | `TransferChatAction` + `transferConversationAction` are conversation-scoped and conditional. The recipient gets the existing assignment event and notification. |
| Assignment | `assignConversationAction` is contact-wide, accepts `u_<userId>`, `t_<teamId>`, and `null`, and is used by the header selector. |
| Queues | Inbox teams exist (`InboxTeam`, `InboxTeamMember`) and are exposed by `useContactAssigneeOptions` as `t_<id>`. |
| Postpone | Does not exist. `Conversation` has no postpone column; the list query has no postpone filter; no cron or job returns postponed chats. |
| Toast | The shared `Toaster` is configured at `position="top-right"`, so the ticket's notice placement already matches. |
| List filters | `buildConversationWhere` builds the list, membership, and summary predicates. It has no postpone predicate. |
| Realtime | `conversationUpdated` carries a bounded `changes` object. The builder realtime adapter does not handle it today. |

## Product decisions

### D1: Who can postpone

Only the advisor who currently owns the conversation (`assignedUserId === currentUserId`) can postpone, release, assign to a queue, or transfer it. The menu disables those items otherwise. Take remains available for chats owned by another advisor.

### D2: Visibility while postponed

A postponed conversation is hidden from the inbox list and from the summary counters until `postponedUntil` is reached. This applies to every viewer, not only the postponing advisor, to avoid another advisor replying to a chat the owner deferred.

### D3: Ownership

Postponing does **not** unassign the conversation. It stays assigned to the same advisor and returns to that advisor's inbox. `postponedUntil` is the only postpone state.

### D4: Persistence

Add a nullable `Conversation.postponedUntil` timestamp. Store UTC; the client formats the due time in the viewer's local timezone. No separate status table is added.

### D5: Return mechanism

- The list query treats a conversation as active when `postponedUntil IS NULL OR postponedUntil <= now()`. This is the safety net for reloads and missed events.
- A schedule cron runs every minute, clears due `postponedUntil` values in bounded batches, and broadcasts `conversationUpdated` with `postponedUntil: null`. Clients reconcile list membership and summary counts, so the chat reappears without a reload.
- Two concurrent scans are safe: the conditional update only clears rows that are still due, and only the winner broadcasts.

### D6: Customer replies during a postpone

The ticket only defines the timed return. A new customer message does **not** cancel the postpone in this ticket. The chat returns at the chosen time. This is documented as a possible follow-up product decision.

### D7: Assignment changes clear the postpone

Releasing, assigning to a queue, transferring, taking, or any other assignment update clears `postponedUntil`. This prevents a stale hide after ownership changes, including API or bot paths.

### D8: Active chat after postponing

After a successful postpone, the row is removed from the list, the summary is refreshed, and the active conversation is cleared if it was the postponed chat. The toast is the confirmation. A deep link can still open the conversation through the existing find endpoint; this ticket does not add a separate postponed detail state.

### D9: Release and queue actions

- «Liberar chat» is conversation-scoped. It requires the current advisor to be the assignee, clears both assignment fields, and emits the existing assignment event with `assignmentKind: "release"`.
- «Asignar usuario a cola de atención» is conversation-scoped. It requires the current advisor to be the assignee, validates that the inbox team belongs to the workspace, sets `assignedInboxTeamId`, clears `assignedUserId`, and emits the assignment event with `assignmentKind: "queue"`.
- Both actions use conditional updates against the expected assignment, mirroring take/transfer, so a race cannot overwrite another advisor's change.
- Both actions clear `postponedUntil`.

### D10: «Fijar conversación»

«Fijar conversación» is the existing follow-up action. Keep the current copy («Marcar para seguimiento» / «Quitar del seguimiento») and behavior. Renaming it would conflict with the existing «Seguimiento» filter and is outside this ticket.

### D11: Return time format

The toast description shows the due time in the viewer's local timezone with a 24-hour format (`HH:mm`), for example «Volverá a tu bandeja a las 15:59.».

### D12: No new notification transport

No push notification, email, or persistent notification row is added. The top-right toast is the only notice.

### D13: No «Pospuestas» filter

The ticket does not ask for a postponed filter. The conversation is hidden and returns automatically. A filter can be added later without changing the data model.

### D14: No change to channel or bot behavior

Postponing is a human-inbox state. It does not disable the bot, change channel windows, or send anything to the customer.

### D15: Realtime payload

Extend the optional `assignmentKind` values with `"release"` and `"queue"`. Extend `RealtimeEventConversationUpdatedChanges` with `postponedUntil?: string | null`. Both are additive and optional for older consumers.

## Functional requirements

### R1: Attention menu

The three-dot menu shows «Atención» in this order:

1. «Tomar chat» (existing; disabled with «Ya lo atiendes tú» when mine).
2. «Liberar chat» (new).
3. «Transferir a un asesor» (existing).
4. «Asignar usuario a cola de atención» (new).
5. «Posponer atención» with submenu: «Por 1 hora», «Por 4 horas», «Por 8 horas», «Por 12 horas» (new).

After a separator, the existing items remain: unread, follow-up, archive, block, delete. Their behavior does not change.

### R2: Postpone action

- The submenu offers exactly four durations in order: 1, 4, 8, 12 hours.
- Selecting a duration calls a server action with the conversation id, the expected assignment, and the duration.
- The server validates workspace access and that the caller is the current assignee, then sets `postponedUntil = now + duration`.
- On success, the client removes the row, refreshes the summary, clears the active detail if needed, and shows the toast.
- The toast title is «Atención pospuesta {hours} hora(s)» and the description is «Volverá a tu bandeja a las {HH:mm}.».
- On failure, show a localized error and refresh the assignment state. Do not remove the row.

### R3: Return

- The cron clears due rows and broadcasts `conversationUpdated`.
- The client handles the event by reconciling membership and refreshing the summary.
- The list query and summary both exclude future `postponedUntil` values.
- A newly inserted message does not prepend a postponed conversation that is not already in the list.

### R4: Release

- Only the current assignee can release.
- The action clears `assignedUserId` and `assignedInboxTeamId` conditionally on the expected assignment.
- On success, update the local assignment, reconcile membership (the row leaves «Mías» and appears as unassigned in the all view), refresh the summary, and show a success toast.
- On failure, show a localized error and refresh the assignment.

### R5: Queue assignment

- Only the current assignee can assign to a queue.
- The action accepts an inbox team id and validates it belongs to the workspace.
- The action sets `assignedInboxTeamId` and clears `assignedUserId` conditionally on the expected assignment.
- On success, update the local assignment, reconcile membership, refresh the summary, and show a success toast.
- The dialog lists only inbox teams (queues), not users. If the workspace has no queues, the item is disabled or the dialog shows an empty state.

### R6: i18n

- Add keys to `en`, `es`, `pt-BR`, and `pt-PT`.
- Spanish is the reference copy.
- All user-facing strings use `useTranslations()`.
- Do not hardcode Spanish text in components.

### R7: Persistence and migration

- Add `postponedUntil` to `packages/database/src/schema/conversation.ts`.
- Generate a Drizzle migration with the new column and a partial index for the due-postpone scan.
- Inspect the generated SQL. Do not apply the migration without separate approval.

### R8: Postponed view and reactivation (approved follow-up)

A hidden chat must be findable before its due time.

- Add a direct «Pospuestas» filter to the inbox filter menu, with a count. It shows only the current advisor's future postpones.
- Add an active filter chip and include the filter in the active-filter count and the clear action.
- Show a «N por volver» pill in the summary bar when the current advisor has postponed chats; clicking it opens the filter.
- Show «Pospuesta hasta las HH:MM» on each postponed row.
- Keep the active detail open after postponing and show a floating green notice at the top-right of the chat: «Atención pospuesta {duración}» and «Volverá a tu bandeja a las HH:MM.» in 24-hour format. The notice disappears when the chat is reactivated or the postpone ends.
- When a postponed chat is opened, replace the composer with a bar that shows the return time and a «Reactivar ahora» button.
- Reactivation is conversation-scoped, requires the current assignee, and clears the exact postpone the client reviewed. A stale value returns `assignmentChanged` 409.
- On success, the composer returns, the row leaves the postponed view, and the summary count decreases.
- A customer message updates the row while the postponed view is active; it does not remove the row. In the normal views, the existing hide rule still applies.

## Acceptance criteria

### Ticket criteria

- [ ] AC-01: The menu keeps «Tomar chat», «Liberar chat», «Transferir a un asesor», «Asignar usuario a cola de atención», «Marcar como no leído», and «Fijar conversación»; each works as described. *(Resto del menú)*
- [ ] AC-02: The submenu shows four options in order: «Por 1 hora», «Por 4 horas», «Por 8 horas», «Por 12 horas». *(Opciones)*
- [ ] AC-03: All four durations work the same; only the time changes. *(Mismo comportamiento)*
- [ ] AC-04: Selecting a duration removes the chat from the advisor's inbox immediately and returns it to that inbox when the time elapses. *(Salida y regreso)*
- [ ] AC-05: The notice shows «Atención pospuesta 1 hora» and «Volverá a tu bandeja a las 15:59.» with the return time in 24-hour format. *(Aviso)*

### Internal criteria

- [ ] AC-06: A non-owner cannot postpone, release, or assign to a queue through a direct action call.
- [ ] AC-07: A postponed conversation is absent from the list and the summary counts until it is due.
- [ ] AC-08: The cron clears due rows and the row reappears live without a reload.
- [ ] AC-09: A postponed conversation that receives a new message is not reinserted into the list while still postponed.
- [ ] AC-10: Release and queue assignment are conversation-scoped and do not modify other conversations of the same contact.
- [ ] AC-11: Release and queue assignment clear `postponedUntil`.
- [ ] AC-12: The four locale files contain the new keys; the builder i18n check passes.
- [ ] AC-13: The generated migration contains only the new column/index; it is not applied automatically.
- [ ] AC-14: No customer-facing message, channel API call, or bot behavior change is introduced by any attention-menu action.
- [ ] AC-15: The «Pospuestas» filter shows only the current advisor's future postpones and its count matches the list.
- [ ] AC-16: A postponed chat can be opened from that view; the composer is replaced by the postpone bar with «Reactivar ahora».
- [ ] AC-17: Reactivation returns the chat to the inbox, removes it from the postponed view, updates the summary, and restores the composer.
- [ ] AC-18: A customer message updates the postponed row while the postponed view is active instead of removing it.

## Copy (Spanish reference)

```text
Menu group:                    Atención
Take:                          Tomar chat
Take hint (mine):              Ya lo atiendes tú.
Release:                       Liberar chat
Transfer:                      Transferir a un asesor
Queue:                         Asignar usuario a cola de atención
Postpone:                      Posponer atención
Postpone 1:                    Por 1 hora
Postpone 4:                    Por 4 horas
Postpone 8:                    Por 8 horas
Postpone 12:                   Por 12 horas

Postpone toast title:          Atención pospuesta 1 hora
Postpone toast description:    Volverá a tu bandeja a las 15:59.

Release success:               Chat liberado
Release success description:   El chat volvió a la bandeja de sin asignar.
Queue success:                 Chat asignado a la cola
Queue success description:     La cola {queue} ahora atiende este chat.
Action failed:                 No se pudo completar la acción. Revisa quién atiende el chat e inténtalo de nuevo.

Postponed filter:              Pospuestas
Summary pill:                  {count} por volver
Row label:                     Pospuesta hasta las {time}
Postpone bar title:            Atención pospuesta hasta las {time}
Postpone bar body:             El chat volverá a tu bandeja automáticamente. Si lo necesitas ahora, reactívalo.
Reactivate button:             Reactivar ahora
Reactivate success title:      Atención reactivada
Reactivate success description: El chat volvió a tu bandeja.
Reactivate failed:             No se pudo reactivar el chat. Revisa quién lo atiende e inténtalo de nuevo.
```

Final English, Brazilian Portuguese, and European Portuguese strings must be natural translations, not placeholders.

## Files affected

| Area | File | Change |
| --- | --- | --- |
| Schema | `packages/database/src/schema/conversation.ts` | Add `postponedUntil` timestamp. |
| Migration | `packages/database/drizzle/<timestamp>_conversation_postponed_until/` | Generated column migration and snapshot. |
| Business | `packages/business/src/conversation/advisor-assignment.ts` | Add release/queue transitions and clear postpone on assignment changes. |
| Business | `packages/business/src/conversation/service.ts` | Add postpone, end-due scan, release/queue methods, and realtime changes. |
| Worker config | `packages/worker-config/src/queues/schedule/index.ts` | Add `scanPostponedConversations` job type and union member. |
| Worker | `apps/worker/src/schedule/handlers/scan-postponed-conversations.ts` | New cron handler. |
| Worker | `apps/worker/src/schedule/handlers/register-schedules.ts` | Register the every-minute cron. |
| Worker | `apps/worker/src/schedule/worker.ts` | Dispatch the new job. |
| Actions | `apps/builder/src/features/conversations/schema/action.ts` | Add postpone/release/queue schemas. |
| Actions | `apps/builder/src/features/conversations/actions/postpone-conversation.action.ts` | New action. |
| Actions | `apps/builder/src/features/conversations/actions/release-conversation.action.ts` | New action. |
| Actions | `apps/builder/src/features/conversations/actions/assign-conversation-queue.action.ts` | New action. |
| UI | `apps/builder/src/features/conversations/components/postpone-chat-action.tsx` | New submenu and toast. |
| UI | `apps/builder/src/features/conversations/components/release-chat-action.tsx` | New menu action. |
| UI | `apps/builder/src/features/conversations/components/assign-queue-action.tsx` | New dialog and menu action. |
| UI | `apps/builder/src/features/conversations/conversation-action.tsx` | Insert the new items in the «Atención» group. |
| Query | `apps/builder/src/features/conversations/queries/build-conversation-where.ts` | Exclude future postponed chats from list and summary. |
| Store | `apps/builder/src/features/chat/store/chat-store.ts` | Remove postponed chats from the list; guard message reinsertion; handle realtime updates. |
| Realtime | `apps/builder/src/features/chat/chat-realtime.tsx` | Handle `conversationUpdated` postpone changes. |
| Types | `packages/partysocket-config/src/schemas.ts` | Add optional `postponedUntil` change and new assignment kinds. |
| Translations | `apps/builder/messages/{en,es,pt-BR,pt-PT}.json` | Add `postponeChat`, `releaseChat`, `assignQueue`. |
| Tests | `packages/business/__tests__/conversation-postpone.test.ts` | Business transitions and due scan. |
| Tests | `apps/builder/__tests__/postpone-chat-action.test.tsx` | Submenu, action call, toast, removal. |
| Tests | `apps/builder/__tests__/conversation-attention-actions.test.ts` | Release/queue actions and schemas. |
| Tests | `apps/builder/src/features/conversations/queries/__tests__/list-conversations.query.test.ts` | Postpone predicate. |
| Tests | `apps/builder/__tests__/chat-store-postpone.test.ts` | Store removal and message guard. |
| Tests | `apps/worker/__tests__/scan-postponed-conversations.test.ts` | Cron handler. |
| Docs | `docs/context/feature/conversation-postpone.md` | Feature context at closure. |
| SDD | `spec/feature/15939/{spec,plan,task,context}.md` | This ticket's records. |

## Verification requirements

### Automated

- `pnpm --filter builder check-types`
- `pnpm --filter @chatbotx.io/business check-types`
- `pnpm --filter @chatbotx.io/worker-config check-types`
- `pnpm --filter worker check-types` (if the worker has the script)
- `pnpm --filter builder lint` (includes the i18n check)
- Targeted Vitest for the new tests and the existing take/transfer assignment suites.
- Root `pnpm lint` before closing the iteration, unless the environment cannot run it; record the reason in `context.md`.

### Manual QA

Use two workspace users and at least one inbox team in development.

1. Open a chat owned by advisor A. The menu shows «Atención» with take disabled, release, transfer, queue, and postpone.
2. Choose «Por 1 hora». The row disappears from the list immediately and the top-right toast shows the correct return time.
3. Confirm the row is absent from the all view and the summary count decreases.
4. Wait for the due time (or shorten the interval in a controlled test). The row reappears without a reload and the summary count increases.
5. Repeat with 4, 8, and 12 hours; confirm the stored timestamps and toast copy.
6. Release a chat. It leaves «Mías» and appears as unassigned in the all view.
7. Assign a chat to a queue. It leaves «Mías», shows the queue in the all view, and the queue assignment survives a reload.
8. Try to postpone/release/queue a chat owned by another advisor through a direct action call. The server rejects it.
9. Confirm the customer receives no message, notice, or webhook from any of these actions.
10. Confirm the other menu items (take, transfer, unread, follow-up, archive, block, delete) still work.

No migration application, service startup, production access, or real provider send is authorized by this specification.

## Skills and rules

Load these skills before implementation:

- `builder-ui-i18n` — menu, dialog, translations.
- `business-data-access` — service/repository boundaries.
- `drizzle-database` — schema and migration generation.
- `worker-development` — schedule cron registration.
- `reliability-concurrency` — conditional updates and scan idempotency.
- `security-review` — authorization and workspace scoping.
- `testing-workflow` — test placement and verification gate.
- `human-writing` — SDD prose without AI tells.

Rules:

- `.agents/rules/data-access.md`: no direct `db` imports in the app layer.
- `.agents/rules/no-dynamic-import.md`: no dynamic imports in packages, worker, integrations, CLI, MCP server, or the JavaScript executor.
- `.agents/rules/git.md`: no staging, commit, push, or branch operations without explicit approval.
- Invariant #4: bind workspace ids with `.bind(null, workspaceId)` when using hook-form actions.
- Invariant #7: every user-facing string uses `useTranslations()`.
- Invariant #9: no new direct `db` usage in `apps/` or `integrations/`.
- Invariant #15: workspace-scoped worker jobs go through the existing blocked-owner guard when applicable; schedule crons are excluded except the broadcast handlers.

## Docs to update at closure

- Create `docs/context/feature/conversation-postpone.md` with the state model, visibility rule, return cron, menu actions, and verification outcome.
- Update `docs/context/feature/conversation-assignment.md` with the release/queue transitions and the `postponedUntil` clearing rule.
- Write `spec/feature/15939/context.md` with files changed, tests run, and deviations.
