# Implementation plan: Attention menu and postpone

## References and approval

- Specification: [spec.md](spec.md)
- Ordered work: [task.md](task.md)
- Ticket: https://redmine.fibrazo.com.co/issues/15939
- Design: https://www.figma.com/design/YkSeUiRk5ZobmfgG90EP31/Chatbotx?node-id=490-27990
- Related: #15947 and #15945.

Status: approved by the user on 2026-11-25 with the option "Alcance completo (Recomendado)". The approval covers the spec and plan, the scoped implementation, the generated migration (not applied), the local tests, and the checks described below. It does not cover Git operations, applying the migration, service startup, production access, or real provider sends.

## Approach

Postpone is a persisted per-conversation state, not a new conversation status or a client-only reminder:

1. Add `Conversation.postponedUntil`.
2. Conditionally set it from a conversation-scoped server action owned by the current assignee.
3. Hide future-postponed conversations from the list, membership endpoint, and summary counts.
4. Clear it when the due time arrives through a schedule cron and broadcast the change for live UI updates.
5. Clear it on any assignment change so a stale hide cannot survive a release, queue, transfer, or take.
6. Add the missing attention actions (release and queue) with the same conversation-scoped, conditional pattern as take/transfer.
7. Add the submenu, dialogs, toasts, and translations.

The list query remains the source of truth. The cron is the live-notification path; a reloaded client is correct even if it missed the event.

## Resolved decisions

The specification D1-D15 are accepted. The implementation follows them. The two decisions worth calling out:

- **D2:** postponed chats are hidden for every viewer, not only the postponing advisor.
- **D6:** customer replies do not cancel a postpone in this ticket; the chat returns at the chosen time.

## Architecture

### Persistence

`packages/database/src/schema/conversation.ts`:

```ts
postponedUntil: timestamp(timestampConfig),
```

A partial index is not required for correctness. The cron query filters `postponedUntil IS NOT NULL AND postponedUntil <= now()`; the list query adds a null-or-past predicate. Generate the migration with the repository script and inspect the SQL. If the generated migration includes unrelated drift, stop and inspect before proceeding.

### Business transitions

`packages/business/src/conversation/advisor-assignment.ts`:

- Extend `TransitionInput` with:
  - `{ kind: "release"; expectedAssignedUserId; expectedAssignedInboxTeamId }`
  - `{ kind: "queue"; inboxTeamId; expectedAssignedUserId; expectedAssignedInboxTeamId }`
- For both kinds, require the actor to be the current assignee and match the expected assignment, then update conditionally.
- Release sets both assignment fields to null.
- Queue validates the team in `InboxTeam` for the workspace, sets `assignedInboxTeamId`, and clears `assignedUserId`.
- Both set `postponedUntil: null`.
- Keep the existing conflict exception (`assignmentChanged`, 409) for races.

`packages/business/src/conversation/service.ts`:

- `postponeForAdvisor({ workspaceId, conversationId, actorUserId, hours, expected... })`: conditional update `postponedUntil = now + hours`, require the actor to be the current assignee, clear nothing else, publish the realtime change.
- `endDuePostponements({ now, limit })`: select due rows in bounded batches, clear them conditionally, invalidate the cache, and broadcast `conversationUpdated` with `postponedUntil: null`.
- `releaseForAdvisor` and `assignToQueueForAdvisor`: call the new transitions, publish the assignment event with `assignmentKind: "release" | "queue"`.
- `updateAssignment` and `publishAssignment` accept the new assignment kinds.
- All assignment transitions clear `postponedUntil`.

`packages/partysocket-config/src/schemas.ts`:

- `assignmentKind?: "transfer" | "take" | "release" | "queue"`.
- `RealtimeEventConversationUpdatedChanges.postponedUntil?: string | null`.

### Worker

`packages/worker-config/src/queues/schedule/index.ts`:

- Add `scanPostponedConversations`.
- Add a `ScheduleJobScanPostponedConversations` type with `data: Record<string, never>`.
- Add it to `ScheduleJobData`.

`apps/worker/src/schedule/handlers/scan-postponed-conversations.ts`:

- Use `distributedLock.runExclusive` with a 55-second TTL.
- Call `conversationService.endDuePostponements()`.
- Log the processed count.

`register-schedules.ts`: register with `pattern: "* * * * *"`.

`schedule/worker.ts`: dispatch the new job.

### Builder actions

`apps/builder/src/features/conversations/schema/action.ts`:

```ts
postponeConversationSchema = z.object({
  conversationId,
  hours: z.union([z.literal(1), z.literal(4), z.literal(8), z.literal(12)]),
  expectedAssignedUserId,
  expectedAssignedInboxTeamId,
})

releaseConversationSchema = z.object({
  conversationId,
  expectedAssignedUserId,
  expectedAssignedInboxTeamId,
})

assignConversationQueueSchema = z.object({
  conversationId,
  inboxTeamId,
  expectedAssignedUserId,
  expectedAssignedInboxTeamId,
})
```

New actions use `workspaceActionClient.bindArgsSchemas(workspaceIdrequestParams).inputSchema(...)` and derive the actor from `ctx.user.id`.

Return values:

- Postpone: `{ id, postponedUntil }`.
- Release/queue: `{ id, assignedUserId, assignedInboxTeamId }`.

### Builder UI

`conversation-action.tsx`:

- Order inside `DropdownMenuGroup`:
  1. `TakeChatAction` (existing).
  2. `ReleaseChatAction` (new).
  3. `TransferChatAction` (existing).
  4. `AssignQueueAction` (new).
  5. `PostponeChatAction` (new submenu).
- Keep the existing separator and the existing unread/follow-up/archive/block/delete items unchanged.

`release-chat-action.tsx`:

- `DropdownMenuItem` trigger with `LogOutIcon` or `UserMinusIcon`.
- Disabled unless `assignment.kind === "mine"` and not pending.
- Calls the action with the expected assignment.
- On success: `applyConversationAssignment` with both fields null and `assignmentKind: "release"`, `reconcileConversationMembership`, `refreshConversationSummary`, success toast.
- On failure: localized error and `refreshConversationAssignment`.

`assign-queue-action.tsx`:

- `DropdownMenuItem` trigger with `UsersIcon`/`ListIcon`.
- Opens a dialog with the workspace inbox teams (filtered from `useContactAssigneeOptions({ autoGroup: false })` to `t_` values).
- Disabled when not mine or there are no queues.
- Calls the action with the selected `inboxTeamId`.
- On success: `applyConversationAssignment` with `assignedUserId: null`, `assignedInboxTeamId`, `assignmentKind: "queue"`, reconcile, summary refresh, success toast.
- On failure: localized error and assignment refresh.

`postpone-chat-action.tsx`:

- `DropdownMenuSub` + `DropdownMenuSubTrigger` + `DropdownMenuSubContent`.
- Four `DropdownMenuItem`s with `1`, `4`, `8`, `12`.
- Disabled unless mine.
- Calls the action with the expected assignment.
- On success:
  - `removeConversation`/`removeConversations` in the store (new store action) to drop the row immediately.
  - If the active conversation matches, clear it.
  - `refreshConversationSummary`.
  - `toast.success(t("successTitle", { hours }), { description: t("successDescription", { time }) })`.
- On failure: localized error and assignment refresh.
- Time formatting: `date-fns` `format(new Date(postponedUntil), "HH:mm")` in the viewer's local timezone.

### List and summary

`buildConversationWhere.ts`:

- Add a predicate when the view is not explicitly restricted:
  ```ts
  addWhereClause(where, {
    OR: [
      { postponedUntil: { isNull: true } },
      { postponedUntil: { lte: options.now ?? new Date() } },
    ],
  })
  ```
- The same function builds the summary wheres, so the counts exclude postponed chats automatically.
- Do not add a `postponed` filter in this ticket.

### Store and realtime

`chat-store.ts`:

- Add `removePostponedConversations(ids: string[])`:
  - filter them out of `conversations`;
  - clear `activeConversationId` and `activeConversationDetail` when the active id is in the set;
  - keep the assignment/transfer notices untouched.
- In `updateConversationViaMessage`, after fetching a missing conversation, do not prepend it if `postponedUntil` is in the future. The existing row-in-list branch remains unchanged.
- `resetState` clears the new state (no extra state is added; the method only filters).

`chat-realtime.tsx`:

- Add a `conversationUpdated` case.
- When `changes.postponedUntil` is present:
  - if the value is `null` or in the past, call `reconcileConversationMembership(workspaceId, data.conversationIds)` and `refreshConversationSummary(workspaceId)`;
  - if the value is in the future, call `removePostponedConversations(data.conversationIds)` and `refreshConversationSummary(workspaceId)`.
- Keep the existing `conversationAssigned` handling.

### Translations

Add to all four locales:

```json
"postponeChat": {
  "action": "Posponer atención",
  "hour1": "Por 1 hora",
  "hour4": "Por 4 horas",
  "hour8": "Por 8 horas",
  "hour12": "Por 12 horas",
  "successTitle": "Atención pospuesta {hours, plural, one {# hora} other {# horas}}",
  "successDescription": "Volverá a tu bandeja a las {time}.",
  "failed": "No se pudo posponer el chat. Revisa quién lo atiende e inténtalo de nuevo."
},
"releaseChat": {
  "action": "Liberar chat",
  "successTitle": "Chat liberado",
  "successDescription": "El chat volvió a la bandeja de sin asignar.",
  "failed": "No se pudo liberar el chat. Revisa quién lo atiende e inténtalo de nuevo."
},
"assignQueue": {
  "action": "Asignar usuario a cola de atención",
  "title": "Asignar a cola de atención",
  "description": "Elige la cola que atenderá este chat.",
  "empty": "No hay colas de atención disponibles.",
  "confirm": "Asignar a {queue}",
  "cancel": "Cancelar",
  "successTitle": "Chat asignado a la cola",
  "successDescription": "La cola {queue} ahora atiende este chat.",
  "failed": "No se pudo asignar el chat a la cola. Revisa quién lo atiende e inténtalo de nuevo."
}
```

English, pt-BR, and pt-PT must be natural translations. The `hour1`/`hour4` copy in English uses singular/plural ("For 1 hour" / "For 4 hours"); use ICU plural where needed.

## Follow-up: postponed view and reactivation

The user approved this follow-up on 2026-11-25 after confirming that hiding a chat must not make it unreachable.

- `listConversationsRequest` and `ConversationFilters` gain `postponedOnly`.
- `buildConversationWhere` switches from the hide predicate to `{ postponedUntil: { gt: now } } + { assignedUserId: currentUserId }` when the filter is active. Without a current user it fails closed. The base summary still hides postponed chats.
- `buildConversationFilterSummaryWheres` adds `postponedWhere`, and `getFilterSummary` returns `direct.postponed`.
- The filter menu, active chips, clear action, active-filter count, and a summary pill use the new count.
- `ConversationItem` shows the return time on postponed rows.
- `MessageComposer` renders `PostponedChatBar` instead of `MessageInput` while the active conversation is postponed. The bar calls `reactivateConversationAction`.
- `reactivateConversationForAdvisor` conditionally clears `postponedUntil` only when the client's reviewed timestamp still matches. The service invalidates and broadcasts `conversationUpdated` with `postponedUntil: null`.
- The store gains `applyConversationPostpone`, which reads the current filter at event time. In the normal views it removes a future-postponed row; in the postponed view it reconciles membership so the row stays or appears. `updateConversationViaMessage` keeps postponed rows while `postponedOnly` is active and still hides them elsewhere.

The prototype is a visual reference for the menu and notice. The implementation uses the existing inbox filter, toast, store, and dialog patterns; it does not port the prototype's static data or page shell.

## Files affected

| Area | File | Change |
| --- | --- | --- |
| Schema | `packages/database/src/schema/conversation.ts` | Add `postponedUntil`. |
| Migration | `packages/database/drizzle/<timestamp>_conversation_postponed_until/` | Generated. |
| Business | `packages/business/src/conversation/advisor-assignment.ts` | Release/queue transitions, clear postpone. |
| Business | `packages/business/src/conversation/service.ts` | Postpone, due scan, release/queue, realtime. |
| Worker config | `packages/worker-config/src/queues/schedule/index.ts` | New job type. |
| Worker | `apps/worker/src/schedule/handlers/scan-postponed-conversations.ts` | New handler. |
| Worker | `apps/worker/src/schedule/handlers/register-schedules.ts` | Cron registration. |
| Worker | `apps/worker/src/schedule/worker.ts` | Dispatch. |
| Types | `packages/partysocket-config/src/schemas.ts` | New changes/kinds. |
| Action schema | `apps/builder/src/features/conversations/schema/action.ts` | New schemas. |
| Actions | `apps/builder/src/features/conversations/actions/postpone-conversation.action.ts` | New. |
| Actions | `apps/builder/src/features/conversations/actions/release-conversation.action.ts` | New. |
| Actions | `apps/builder/src/features/conversations/actions/assign-conversation-queue.action.ts` | New. |
| UI | `apps/builder/src/features/conversations/components/postpone-chat-action.tsx` | New. |
| UI | `apps/builder/src/features/conversations/components/release-chat-action.tsx` | New. |
| UI | `apps/builder/src/features/conversations/components/assign-queue-action.tsx` | New. |
| UI | `apps/builder/src/features/conversations/conversation-action.tsx` | Insert items. |
| Query | `apps/builder/src/features/conversations/queries/build-conversation-where.ts` | Postpone predicate. |
| Store | `apps/builder/src/features/chat/store/chat-store.ts` | Removal and message guard. |
| Realtime | `apps/builder/src/features/chat/chat-realtime.tsx` | `conversationUpdated` handling. |
| Translations | `apps/builder/messages/{en,es,pt-BR,pt-PT}.json` | New namespaces. |
| Query | `apps/builder/src/features/conversations/schema/query.ts` | `postponedOnly` request flag. |
| Summary | `apps/builder/src/features/conversations/schema/resource.ts` | `direct.postponed` count. |
| Filters | `apps/builder/src/features/conversations/conversation-filter.tsx` | «Pospuestas» direct filter. |
| List | `apps/builder/src/features/conversations/conversation-list.tsx` | Active chip and summary pill. |
| Row | `apps/builder/src/features/conversations/conversation-item.tsx` | Return-time chip. |
| Composer | `apps/builder/src/features/messages/components/postponed-chat-bar.tsx` | New postpone bar. |
| Notice | `apps/builder/src/features/messages/components/postpone-notice.tsx` | Floating green notice in the open chat. |
| Composer | `apps/builder/src/features/messages/components/message-composer.tsx` | Gate on postponedUntil. |
| Action | `apps/builder/src/features/conversations/actions/reactivate-conversation.action.ts` | New. |
| Store | `apps/builder/src/features/chat/store/chat-store.ts` | `applyConversationPostpone` and postponed-view guards. |
| Realtime | `apps/builder/src/features/chat/chat-realtime.tsx` | Delegate to `applyConversationPostpone`. |
| Tests | See spec. | New/updated tests. |
| Docs | `docs/context/feature/conversation-postpone.md` | New. |
| Docs | `docs/context/feature/conversation-assignment.md` | Update. |
| SDD | `spec/feature/15939/context.md` | Closure. |

## Verification

### Automated

- `pnpm --filter builder check-types`
- `pnpm --filter @chatbotx.io/business check-types`
- `pnpm --filter @chatbotx.io/worker-config check-types`
- `pnpm --filter worker check-types`
- `pnpm --filter builder lint`
- Targeted Vitest:
  - `packages/business/__tests__/conversation-postpone.test.ts`
  - `apps/builder/__tests__/postpone-chat-action.test.tsx`
  - `apps/builder/__tests__/conversation-attention-actions.test.ts`
  - `apps/builder/__tests__/chat-store-postpone.test.ts`
  - `apps/builder/src/features/conversations/queries/__tests__/list-conversations.query.test.ts`
  - `apps/worker/__tests__/scan-postponed-conversations.test.ts`
  - Existing `take-chat-action`, `transfer-chat-action`, and assignment transition suites.
- Root `pnpm lint` before closing, unless the environment cannot run it.

### Manual QA

The full script is in [spec.md](spec.md#manual-qa). The minimum gate:

1. The menu shows all attention items in order.
2. Postpone 1/4/8/12 removes the row and shows the correct toast.
3. The row returns at the due time without a reload.
4. Release and queue assignment change the assignment as described and clear any postpone.
5. A non-owner is rejected by the server actions.
6. The customer sees no change.

No migration application, service startup, production access, or real provider send is authorized.

## Risk assessment

| Risk | Level | Mitigation |
| --- | --- | --- |
| Hiding a chat globally could surprise another advisor | Medium | The chat is owned by the postponing advisor and the assignment block already prevents others from replying. The ticket says it leaves the inbox. Documented in D2. |
| A missed cron leaves a chat hidden | Medium | The list query treats `postponedUntil <= now()` as active even if the column was not cleared. The next cron clears and broadcasts. |
| Two scans broadcast duplicate events | Low | The conditional update returns rows only for the winner; the loser broadcasts nothing. |
| A message reinserts a postponed chat | Medium | Guard the missing-conversation branch in `updateConversationViaMessage`. |
| Release/queue actions race with a transfer | Medium | Conditional update on both expected assignment fields; return `assignmentChanged` 409. |
| Queue assignment to a team outside the workspace | Low | Validate the team in the business layer before updating. |
| i18n key drift | Low | The builder i18n check fails on missing keys. |
| Generated migration includes unrelated drift | Medium | Inspect the generated SQL; stop and report if it is not scoped. |

## Execution order

1. Persistence and migration.
2. Business transitions and due scan.
3. Worker cron.
4. Realtime types.
5. Actions and schemas.
6. UI and translations.
7. Query/store/realtime client changes.
8. Tests and checks.
9. Docs and context.
