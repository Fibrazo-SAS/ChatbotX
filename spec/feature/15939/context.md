# Context: Attention menu and postpone

## Scope and approval

The user approved the full scope on 2026-11-25 ("Alcance completo (Recomendado)"). The approval covered the spec and plan, the scoped implementation, the generated migration, local tests, and verification. It did not cover Git operations, service startup, production access, or real provider sends.

The user later approved running migrations locally ("ok corre migraciones en local"). The migration was applied to the local development database on 2026-11-25. It has not been applied to any shared or production environment.

The user approved the postponed-view follow-up after confirming that hiding a chat must not make it unreachable.

## What was implemented

- `Conversation.postponedUntil` plus a generated Drizzle migration. The migration SQL contains only the new column and its partial index.
- Conversation-scoped postpone action with four durations (1, 4, 8, 12 hours), conditional on the current user/team assignment.
- Per-minute `scanPostponedConversations` cron that clears due rows in bounded batches and broadcasts `conversationUpdated` with `postponedUntil: null`.
- List, membership, and summary predicates that hide future postpones and treat due ones as active.
- Store removal of postponed rows and a guard against reinserting them when a new message arrives.
- Realtime handling for the new `postponedUntil` change.
- Missing attention-menu actions: «Liberar chat» and «Asignar usuario a cola de atención», both conversation-scoped and conditional. Both clear the postpone.
- Postpone submenu, release item, queue dialog, and translations in all four builder locales.
- «Pospuestas» inbox filter with count, active chip, and a «N por volver» summary pill. It shows only the current advisor's future postpones.
- Return-time chip on postponed rows.
- Floating green «Atención pospuesta {duración}» card at the top-right of the open chat, with the return time in 24-hour format. The active detail stays open after postponing so the card and the reactivation bar remain visible.
- `PostponedChatBar` replaces the composer while the active chat is postponed, with «Reactivar ahora».
- `reactivateConversationAction` conditionally clears the exact postpone the client reviewed, returns the chat to the inbox, and removes it from the postponed view.
- `applyConversationPostpone` keeps the postponed view consistent across local actions and realtime events; customer messages update postponed rows instead of removing them while that view is active.
- New tests and updates to the existing assignment transition expectations.

## Files changed

- Schema: `packages/database/src/schema/conversation.ts`
- Migration: `packages/database/drizzle/20261125203214_conversation_postponed_until/`
- Realtime types: `packages/partysocket-config/src/schemas.ts`
- Business transitions: `packages/business/src/conversation/advisor-assignment.ts`
- Business service: `packages/business/src/conversation/service.ts`
- Worker config: `packages/worker-config/src/queues/schedule/index.ts`
- Worker cron: `apps/worker/src/schedule/handlers/scan-postponed-conversations.ts`
- Worker registration: `apps/worker/src/schedule/handlers/register-schedules.ts`
- Worker dispatch: `apps/worker/src/schedule/worker.ts`
- Action schemas: `apps/builder/src/features/conversations/schema/action.ts`
- Actions: `apps/builder/src/features/conversations/actions/postpone-conversation.action.ts`, `release-conversation.action.ts`, `assign-conversation-queue.action.ts`, `reactivate-conversation.action.ts`
- UI: `apps/builder/src/features/conversations/components/postpone-chat-action.tsx`, `release-chat-action.tsx`, `assign-queue-action.tsx`; `apps/builder/src/features/messages/components/postponed-chat-bar.tsx`
- Composer: `apps/builder/src/features/messages/components/message-composer.tsx`, `postpone-notice.tsx`
- Menu: `apps/builder/src/features/conversations/conversation-action.tsx`
- Query: `apps/builder/src/features/conversations/queries/build-conversation-where.ts`, `apps/builder/src/features/conversations/schema/query.ts`, `apps/builder/src/features/conversations/schema/resource.ts`
- List/filter/row: `apps/builder/src/features/conversations/conversation-filter.tsx`, `conversation-list.tsx`, `conversation-item.tsx`
- Store: `apps/builder/src/features/chat/store/chat-store.ts`
- Realtime: `apps/builder/src/features/chat/chat-realtime.tsx`
- Locales: `apps/builder/messages/{en,es,pt-BR,pt-PT}.json`
- Tests: `packages/business/__tests__/conversation-postpone.test.ts`, updated `conversation-assignment-transitions.test.ts`, `apps/builder/__tests__/postpone-chat-action.test.tsx`, `postponed-chat-bar.test.tsx`, `postpone-notice.test.tsx`, `conversation-attention-actions.test.tsx`, `chat-store-postpone.test.ts`, updated `list-conversations.query.test.ts`, `conversation-filter-feedback.test.tsx`, `chat-transfer-realtime.test.tsx`, `apps/worker/__tests__/scan-postponed-conversations.test.ts`
- Docs: `docs/context/feature/conversation-postpone.md`, updated `conversation-assignment.md` and `conversation-inbox-filters.md`
- SDD: `spec/feature/15939/{spec,plan,task,context}.md`

## Verification

Completed:

- `pnpm lint`: passed, including the translation check.
- `pnpm --filter builder check-types`: passed.
- `pnpm --filter @chatbotx.io/business check-types`: passed with an 8 GB Node heap.
- `pnpm --filter worker check-types`: passed.
- `pnpm --filter @chatbotx.io/worker-config check-types`: passed.
- Focused tests:
  - Business postpone, reactivation, and assignment transitions: 26 tests passed.
  - Builder attention/postpone/store/query/filter/reactivation: 50 tests passed.
  - Realtime postpone/assignment event handling: 5 tests passed.
  - Worker scan and schedule registration: 8 tests passed.
- Full suites:
  - Builder: 425 files, 2,835 tests passed.
  - Business: 155 files, 1,735 tests passed.
  - Worker: 205 files, 1,985 tests passed.

Local migration:

- Applied to `localhost:5433/chatbotx` on 2026-11-25.
- Verified `Conversation.postponedUntil` and `Conversation_postponedUntil_idx`.
- Not applied to shared or production environments.

Not run:

- Manual two-advisor QA with an inbox team. No browser or service session was started.

## Deviations and decisions

- The ticket said «Liberar chat», «Asignar usuario a cola de atención», and «Fijar conversación» did not change, but the first two were absent in this source. They were implemented as part of the approved full scope.
- «Fijar conversación» remains the existing follow-up action with its current copy. Renaming it would conflict with the «Seguimiento» filter and was outside the ticket.
- Postponed chats are hidden from the normal views, not only for the postponing advisor. The approved follow-up adds a «Pospuestas» filter that shows only the current advisor's future postpones, so the chat is hidden but recoverable.
- A customer reply does not cancel the postpone in this ticket. The chat returns at the chosen time. While the postponed view is active, a customer message updates the row instead of removing it.
- The active conversation stays open after postponing. The row leaves the normal list, and the chat shows the floating postpone card at the top-right plus the blocked composer with «Reactivar ahora». The card is the confirmation; it disappears on reactivation or when the postpone ends.
- The due scan runs every minute. The list query treats due values as active even if the scan is delayed, so the UI is correct on reload; the scan provides the live return.
- Reactivation is conditional on the exact `postponedUntil` the client reviewed. A concurrent re-postpone returns `assignmentChanged` 409.
- No new notification transport, permission key, environment variable, dependency, or provider behavior was added.

## Manual QA pending

1. Open a chat owned by advisor A. Verify the menu order and the disabled second line on «Tomar chat».
2. Choose «Por 1 hora». Verify the row disappears immediately and the toast shows the correct 24-hour return time.
3. Verify the row is absent from the all view and the summary count decreases.
4. Wait for the due time (or shorten the interval in a controlled test). Verify the row returns without a reload.
5. Repeat with 4, 8, and 12 hours; check the stored timestamps and toast copy.
6. Open the «Pospuestas» filter. Verify it shows the postponed chat with the return time and the count.
7. Open the postponed chat. Verify the composer is replaced by the postpone bar and «Reactivar ahora».
8. Reactivate it. Verify the composer returns, the row leaves «Pospuestas», and the summary count decreases.
9. Release a chat. Verify it leaves «Mías» and appears as unassigned in the all view.
10. Assign a chat to a queue. Verify it leaves «Mías» and shows the queue after a reload.
11. Call postpone/release/queue/reactivate directly for another advisor's chat. Verify the server rejects the action.
12. Confirm the customer receives no message, notice, or webhook from any attention-menu action.
13. Verify take, transfer, unread, follow-up, archive, block, and delete still work.

## Next steps

- Run the manual QA above.
- Apply the migration to shared/production environments when the release process allows it.
- Decide whether a customer reply should cancel a postpone early; if so, add that behavior centrally in the incoming-message path with its own tests.
