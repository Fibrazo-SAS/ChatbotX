# Plan: Conversation Inbox Channel, Assignee, and Filters

## Approach

The existing inbox already loads conversations through the chat store, oRPC, `listConversations`, `conversationService`, and the sharded message repository. Extend that path instead of adding a second list endpoint or a client-side copy of the conversation set.

The implementation has four parts:

1. Extend the typed list request, response, chat-store state, and where builder with the ticket filters and summary metadata.
2. Add workspace-scoped aggregate reads for summary, direct-filter, channel, and assignee counts. Add a batch, shard-safe message-count read for the current cursor page.
3. Replace the generic conversation-filter presentation with the six-option menu and applied-filter chips from the supplied reference. Rework each conversation row to consume the enriched response.
4. Cover filter composition, authorization-derived “Mías”, date boundaries, count aggregation, sharded message totals, and state updates with focused tests.

## Planned behavior decisions

- `webchat` remains the persisted `ChannelType`; this inbox UI labels it “Portal” to match the ticket. No channel enum or integration naming changes are included.
- The ticket filters use a dedicated request shape: multiple `channels`, a user-derived `mine` flag, `unassigned`, a selected assignee, and a created-at range. The existing `channel`, `assignedId`, `tags`, and `contactFilter` fields remain accepted for compatibility with existing callers.
- “Mías” sends no user ID from the browser. The authenticated query derives the current user after workspace authorization, then applies that ID in the server-side predicate.
- Filters combine with AND semantics. A set of selected channels is one OR criterion. Mías and Sin asignar can be selected together and return zero results.
- The row channel is the contact inbox matching the latest message's `contactInboxId`; if no latest message is present, use the most recently active contact inbox. Keep every contact inbox in the response because other consumers use it.
- Existing inbox-team assignments remain assignments. Their rows use a neutral team pill and they remain selectable through the existing assignee option source, visually distinguished from user agents.
- No database migration is planned. The message total is read from the existing message shards for the conversations in the loaded page.

## Implementation steps

### 1. Extend the conversation-list contracts and predicates

**Affected:**

- `apps/builder/src/features/conversations/schema/query.ts`
- `apps/builder/src/features/conversations/schema/resource.ts`
- `apps/builder/src/features/conversations/queries/build-conversation-where.ts`
- `apps/builder/src/features/conversations/queries/list-conversations.query.ts`
- `apps/builder/src/features/chat/store/chat-store.ts`

**Changes:**

- Define validated filter fields for multiple channels, user-derived mine, unassigned, one assignee, preset/custom creation-date range, and the selected range's inclusive boundaries.
- Extend `ConversationFilters` and the list response with the current filter summary: unfiltered total, filtered total, direct-filter counts, channel counts, assignee counts, and current-page `messageCount`.
- Refactor `buildConversationWhere` so it builds a reusable base predicate without cursor state, applies the ticket filters, and then adds the cursor only for page retrieval. Preserve existing archive, block, keyword, email/phone permission, bot-category, legacy assignment, status/tag, and contact-filter predicates.
- Resolve “Mías” from the authenticated member rather than a browser-provided identity. Preserve the existing authorization check before executing a data query.
- Convert the selected date preset or custom local calendar range to inclusive `createdAt` boundaries. Keep the range calculation and label mapping in one typed helper so UI and query options cannot drift.
- Update the chat store to retain and replace summary metadata when the first page is reloaded, while appending cursor pages without double-counting.

### 2. Add aggregate and sharded count reads behind data-access boundaries

**Affected:**

- `packages/business/src/conversation/service.ts`
- `packages/database/src/repositories/message/message-repository.ts`
- `packages/database/src/sharding/message/repository/sharded-message-repository.ts`
- `apps/builder/src/features/conversations/queries/list-conversations.query.ts`
- `packages/database/__tests__/sharded-message-repository.test.ts`

**Changes:**

- Add conversation-service methods that receive the prebuilt, workspace-scoped base predicate and return the total plus grouped direct-filter, channel, user-assignee, and team-assignee counts. Count variants omit their own dimension while retaining the other applied criteria, so each displayed value matches the result after choosing that option.
- Use aggregate database queries for filter metadata. Do not derive totals or option counts from the current cursor page.
- Extend `IMessageRepository` with a batch count method keyed by `workspaceId` and the loaded conversation IDs. The sharded implementation selects all readable shards, groups by `conversationId` inside each shard, and sums the results in memory.
- The batch count includes the workspace predicate on every shard query, includes the workspace write shard, and requires complete shard results. It must not issue one full-history scan per row or query message tables from the builder.
- Enrich only the cursor page with message totals. Preserve the existing last-message lookup and fallback behavior for the preview.

### 3. Build the inbox list, rows, and filter interaction

**Affected:**

- `apps/builder/src/features/conversations/conversation-list.tsx`
- `apps/builder/src/features/conversations/conversation-filter.tsx`
- `apps/builder/src/features/conversations/conversation-item.tsx`
- `apps/builder/src/features/chat/store/chat-store.ts`
- `apps/builder/src/features/inboxes/components/inbox-icon.tsx` only if its existing public configuration cannot render the compact channel badge without duplication

**Changes:**

- Keep the existing form/store reload flow, search action, create-contact trigger, deep-link selection, virtualized pagination, and loading footer. Replace the generic filter popover content with the ticket's six-option hierarchical menu.
- Implement direct toggles, multi-channel checkboxes, single assignee selection with search, date presets, a custom range calendar, filter count badge, summary, amber unassigned shortcut, removable chips, and clear-all behavior.
- Use filter metadata returned by the server for every count. Selecting or removing a filter resets the cursor, removes a deep-linked selection as today, and reloads the list through the existing debounce path.
- Update rows with the reference hierarchy: avatar channel badge, unread name and dot, creation age, single-line preview, channel pill, user/team or unassigned pill, message icon/count, and selected green background. Keep the existing Ads pill where it applies.
- When selecting an unread conversation marks it read, update or reload the filtered list and summary so an active unread filter cannot retain a now-read row or stale count.
- Use `InboxIcon` and existing UI primitives. New labels, channel display names, age labels, summaries, filter labels, custom-range controls, and accessibility names use `useTranslations()` and RTL-safe logical classes.

### 4. Add focused coverage and document the iteration

**Affected:**

- `apps/builder/src/features/conversations/queries/__tests__/list-conversations.query.test.ts`
- `apps/builder/__tests__/chat-store.test.ts`
- `packages/database/__tests__/sharded-message-repository.test.ts`
- New or existing builder component test location, only if the current test setup can exercise filter-menu behavior
- `apps/builder/messages/en.json`
- `apps/builder/messages/es.json`
- `apps/builder/messages/pt-BR.json`
- `apps/builder/messages/pt-PT.json`
- `docs/context/feature/conversation-inbox-filters.md`
- `spec/feature/15860/task.md`
- `spec/feature/15860/context.md`

**Changes:**

- Add query tests for multiple channels, AND composition, derived mine scope, unassigned, unread, preset/custom creation-date boundaries, legacy request compatibility, and permission-preserving keyword behavior.
- Add repository tests that prove the message-count aggregation merges multiple shards, preserves workspace scope, includes the write shard, returns zero for conversations without messages, and fails instead of reporting an incomplete total when a shard read fails.
- Add store/component coverage for filter reset, cursor reload, chips/clear-all, summary updates, and unread-row removal after it is read, where the existing test harness supports those boundaries.
- Add all translations and close the iteration with the context document after verification.

## Risks and controls

| Risk | Control |
| --- | --- |
| Historical message shards make totals slow or incomplete. | Aggregate once per loaded page across shards, include the write shard, require complete results, and cover cross-shard behavior in repository tests. |
| Aggregate counts can differ from filtered results. | Generate count predicates from the same base filter helper and omit only the option being counted. |
| A browser could request another member's “Mías” list. | Accept only a boolean and inject the authenticated member ID on the server. |
| Replacing the current filter popover can hide advanced contact filters. | Resolve the product decision below before implementing the menu replacement. |
| Existing multi-channel contacts can show a misleading row channel. | Select the latest message's contact inbox for presentation and retain current contact-inbox relation data. |

## Verification

After implementation, run in this order:

```bash
pnpm lint
pnpm --filter @chatbotx.io/database check-types
pnpm --filter builder check-types
pnpm --filter @chatbotx.io/database test
pnpm --filter builder test
```

No migration, seeder, dependency installation, service start, or production operation is part of this plan.

## Approval-dependent decisions

1. The current filter trigger exposes `ContactFilterDialog` for arbitrary contact conditions. The requested menu has exactly six entries. Recommended: ship the six-entry ticket menu and retain advanced contact filtering in a separate, clearly labeled control outside that menu. Its exact placement is not supplied by the ticket.
2. This plan treats `webchat` as the ticket's “Portal” label only in the conversation inbox. Confirm this is the intended product label.
3. This plan keeps Mías and Sin asignar combinable because the written ticket requires AND composition. Confirm this takes precedence over the supplied reference's mutual-exclusion interaction.

## Approval gate

Implementation requires explicit approval of this plan and the three approval-dependent decisions. The next artifact after approval is `spec/feature/15860/task.md`; no production code will be changed before that approval.
