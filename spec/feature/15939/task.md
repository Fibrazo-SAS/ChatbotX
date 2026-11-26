# Tasks: Attention menu and postpone

References: [spec.md](spec.md) · [plan.md](plan.md)

## Status and execution boundary

The user approved the full scope on 2026-11-25: spec and plan, scoped implementation, generated migration, local tests, and verification. The checklist below is complete except for the manual QA recorded in [context.md](context.md). No Git operation, migration application, service startup, production access, or real provider send was authorized.

## 1. Persistence

- [x] Add `postponedUntil` to `packages/database/src/schema/conversation.ts`.
- [x] Generate the Drizzle migration and inspect the SQL.
- [x] Confirm the generated migration contains only the new column (and optional index).

## 2. Business layer

- [x] Add release/queue transitions to `packages/business/src/conversation/advisor-assignment.ts`.
- [x] Clear `postponedUntil` on every assignment transition and on `updateAssignment`.
- [x] Add `postponeForAdvisor` to `packages/business/src/conversation/service.ts`.
- [x] Add `endDuePostponements` with bounded batches and conditional clears.
- [x] Broadcast `conversationUpdated` with `postponedUntil` on postpone and on due clear.
- [x] Publish `assignmentKind: "release" | "queue"`.

## 3. Worker

- [x] Add `scanPostponedConversations` to `packages/worker-config/src/queues/schedule/index.ts`.
- [x] Add the handler `apps/worker/src/schedule/handlers/scan-postponed-conversations.ts`.
- [x] Register the every-minute cron.
- [x] Dispatch the job in `apps/worker/src/schedule/worker.ts`.

## 4. Realtime types

- [x] Add `postponedUntil?: string | null` to `RealtimeEventConversationUpdatedChanges`.
- [x] Extend `assignmentKind` with `release` and `queue`.

## 5. Builder actions

- [x] Add postpone/release/queue schemas to `apps/builder/src/features/conversations/schema/action.ts`.
- [x] Add `postpone-conversation.action.ts`.
- [x] Add `release-conversation.action.ts`.
- [x] Add `assign-conversation-queue.action.ts`.

## 6. Builder UI

- [x] Add `PostponeChatAction` with the 1/4/8/12 submenu and toast.
- [x] Add `ReleaseChatAction`.
- [x] Add `AssignQueueAction` with a queue-only dialog.
- [x] Insert the new items in `conversation-action.tsx` in the agreed order.
- [x] Keep the existing follow-up/unread/archive/block/delete behavior.
- [x] Add translations to `en`, `es`, `pt-BR`, and `pt-PT`.

## 7. List, store, and realtime

- [x] Exclude future postponed chats in `buildConversationWhere`.
- [x] Add `removePostponedConversations` to `chat-store.ts`.
- [x] Guard `updateConversationViaMessage` against reinserting a postponed chat.
- [x] Handle `conversationUpdated` postpone changes in `chat-realtime.tsx`.

## 7b. Postponed view and reactivation

- [x] Add `postponedOnly` to the list request and store filters.
- [x] Invert the postpone predicate for the postponed view and add the current-user scope.
- [x] Add `direct.postponed` to the summary and `postponedWhere`.
- [x] Add the «Pospuestas» filter, active chip, active count, and summary pill.
- [x] Show the return time on postponed rows.
- [x] Keep the active detail open and show the floating postpone notice with the duration and 24-hour return time.
- [x] Add `PostponedChatBar` and gate the composer while postponed.
- [x] Add `reactivateConversationAction` and the conditional business transition.
- [x] Add `applyConversationPostpone` and keep postponed rows visible in the postponed view.
- [x] Add tests for the filter, reactivation, store, and realtime.

## 8. Tests

- [x] Business: postpone, release, queue, due scan, conditional races.
- [x] Builder: postpone submenu, action call, toast, removal.
- [x] Builder: release/queue actions and schemas.
- [x] Query: postponed predicate.
- [x] Store: removal and message guard.
- [x] Worker: scan handler.
- [x] Existing take/transfer suites still pass.

## 9. Verification

- [x] `pnpm --filter builder check-types`
- [x] `pnpm --filter @chatbotx.io/business check-types`
- [x] `pnpm --filter @chatbotx.io/worker-config check-types`
- [x] `pnpm --filter worker check-types` (if available)
- [x] `pnpm --filter builder lint`
- [x] Targeted Vitest runs.
- [x] Root `pnpm lint` or record the blocker.

## 10. Closure

- [x] Create `docs/context/feature/conversation-postpone.md`.
- [x] Update `docs/context/feature/conversation-assignment.md`.
- [x] Write `spec/feature/15939/context.md`.
- [x] Report the migration path and that it was not applied.
