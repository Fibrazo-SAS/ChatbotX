# Postponing a conversation and the attention menu

## Scope

Ticket #15939 adds the postpone action to the advisor's attention menu and completes the menu items that the ticket lists but this source did not have: release and queue assignment. Postpone is not a conversation status and does not create a message.

## State model

`Conversation.postponedUntil` is a nullable timestamp:

- `NULL` or a past value: the chat is active.
- A future value: the chat is postponed and hidden.

The assignment does not change. An eligible advisor can postpone their own chat or a chat with neither an assigned user nor an assigned team. A fully unassigned chat returns to «Sin asignar». Assigned-only members cannot postpone or reactivate unassigned chats; the server enforces these rules independently of the menu state. Chats owned by another advisor or assigned to a team remain ineligible.

The four durations are 1, 4, 8, and 12 hours. `postponeConversationAction` is conversation-scoped and conditional on the user and team assignment the client reviewed. A stale assignment returns `assignmentChanged` with status 409.

## Visibility and return

`buildConversationWhere` adds a predicate that keeps a row only when `postponedUntil IS NULL OR postponedUntil <= now()`. The same builder feeds the list, the membership endpoint, and the summary counts, so a postponed chat disappears from all three.

A schedule cron (`scanPostponedConversations`) runs every minute. It selects due rows in bounded batches, clears `postponedUntil` with a conditional update, invalidates the conversation cache, and broadcasts `conversationUpdated` with `postponedUntil: null`. Clients reconcile membership and summary counts, so the chat reappears without a reload.

Two overlapping scans are safe: only the transaction that actually clears a row broadcasts it. If the cron misses a run, the list query still treats a due postpone as active on the next load.

A new customer message does not cancel the postpone in this ticket. `updateConversationViaMessage` refuses to prepend a still-postponed conversation that is missing from the list, and removes a loaded row that is still postponed. The chat returns at the chosen time.

## Active detail

After a successful postpone, the client removes the row from the normal list but keeps the active detail open. The chat shows a floating green notice at the top-right: «Atención pospuesta {duración}» and the return destination and time in 24-hour format. Unassigned chats identify «Sin asignar» as the destination. The notice is driven by a local `postponeNotices` map and disappears when the chat is reactivated or the postpone ends. The «Pospuestas» filter is the way to find the chat again before the due time.

## Postponed view and reactivation

The inbox filter menu has a direct «Pospuestas» entry with a count. The filter sets `postponedOnly`, which changes the predicate from the hide rule to:

- `postponedUntil > now()`;
- `assignedUserId = currentUserId`, or both assignment fields are null when the member has access to unassigned chats.

Without a current user the query fails closed. Assigned-only members see only their own postponed chats; eligible members with broader contact access can also see fully unassigned postponements. The base summary still hides postponed chats, and `direct.postponed` follows the same visibility rule. The summary bar shows a «N por volver» pill when that count is positive. The active chip and the clear action include the new filter, and postponed rows show «Pospuesta hasta las HH:MM».

Opening a postponed chat replaces the composer with `PostponedChatBar`. The bar shows the return time and a «Reactivar ahora» button. `reactivateConversationAction` is conversation-scoped and accepts the current assignee or an eligible advisor for a fully unassigned chat; it clears `postponedUntil` only when the assignment and timestamp still match those the client reviewed. A concurrent assignment or re-postpone returns `assignmentChanged` (409). On success the bar unmounts, the composer returns, the row leaves the postponed view, and the summary count decreases.

`applyConversationPostpone` reads the current filter at event time. In the normal views it removes a future-postponed row; in the postponed view it reconciles membership so the row stays or appears. `updateConversationViaMessage` follows the same rule: a customer message updates a postponed row while the postponed view is active, and still hides it elsewhere.

## Release and queue assignment

The attention menu now has:

1. Tomar chat
2. Liberar chat
3. Transferir a un asesor
4. Asignar usuario a cola de atención
5. Posponer atención (1, 4, 8, 12 horas)

The existing unread, follow-up, archive, block, and delete items remain after the separator.

`releaseConversationAction` and `assignConversationQueueAction` use the same conditional transition path as take and transfer. They require the caller to be the current assignee, match the expected user/team assignment, and are conversation-scoped, so sibling conversations of the same contact are unchanged.

Release clears both assignment fields. Queue assignment validates that the inbox team belongs to the workspace, then sets `assignedInboxTeamId` and clears `assignedUserId`. Both transitions clear `postponedUntil`.

The queue dialog lists inbox teams only. A workspace without teams shows an empty state.

The existing follow-up action is still labelled "Marcar para seguimiento" and is not renamed; the ticket's "Fijar conversación" maps to it.

## Realtime contract

`RealtimeEventConversationUpdatedChanges` gained `postponedUntil?: string | null`. `assignmentKind` now accepts `release` and `queue` in addition to `transfer` and `take`.

The builder handles `conversationUpdated` only when `postponedUntil` is present and no assignment field changed; assignment changes continue through `conversationAssigned` and the existing reconciliation. A future value removes the row; a null or past value reconciles membership.

## Files

- Schema: `packages/database/src/schema/conversation.ts`
- Migration: `packages/database/drizzle/20261125203214_conversation_postponed_until/`
- Business transitions: `packages/business/src/conversation/advisor-assignment.ts`
- Service and due scan: `packages/business/src/conversation/service.ts`
- Cron: `apps/worker/src/schedule/handlers/scan-postponed-conversations.ts`
- Cron registration: `apps/worker/src/schedule/handlers/register-schedules.ts`
- Actions: `apps/builder/src/features/conversations/actions/{postpone,release,assign-conversation-queue,reactivate-conversation}.action.ts`
- UI: `apps/builder/src/features/conversations/components/{postpone-chat,release-chat,assign-queue}-action.tsx`
- Composer: `apps/builder/src/features/messages/components/postponed-chat-bar.tsx`, `message-composer.tsx`
- Menu/filter/list: `apps/builder/src/features/conversations/conversation-action.tsx`, `conversation-filter.tsx`, `conversation-list.tsx`, `conversation-item.tsx`
- Query/contracts: `apps/builder/src/features/conversations/queries/build-conversation-where.ts`, `schema/query.ts`, `schema/resource.ts`
- Store: `apps/builder/src/features/chat/store/chat-store.ts`
- Realtime: `apps/builder/src/features/chat/chat-realtime.tsx`
- Event contract: `packages/partysocket-config/src/schemas.ts`

## Verification

Completed:

- `pnpm lint` passed, including the translation check.
- `pnpm --filter builder check-types` passed.
- `pnpm --filter @chatbotx.io/business check-types` passed with an 8 GB Node heap.
- `pnpm --filter worker check-types` passed.
- `pnpm --filter @chatbotx.io/worker-config check-types` passed.
- Focused tests: business postpone/reactivation/assignment transitions, builder postpone/attention actions, postponed view, store, query predicate, realtime event handling, worker scan.
- Full suites: builder 425 files / 2,835 tests, business 155 files / 1,735 tests, worker 205 files / 1,985 tests.
- The migration was applied to the local development database and verified (`postponedUntil` column and partial index). It has not been applied to shared or production environments.

Pending:

- Manual QA with two advisors and an inbox team: menu order, 1/4/8/12 postpone, immediate removal, live return at the due time, the postponed filter, reactivation, release, queue assignment, non-owner rejection, and no customer-visible change.
