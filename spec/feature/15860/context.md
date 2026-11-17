# Context: Conversation Inbox Channel, Assignee, and Filters

> Ticket: #15860 — closed 2026-11.

## Summary

Implemented the conversation inbox redesign from the ticket and the supplied
reference, following `plan.md`:

- Extended the list request/state with unread, mine, unassigned, multi-channel,
  single-assignee, and created-at range filters. Mías is derived server-side
  from the authenticated member and fails closed when there is none.
- Added a workspace-scoped aggregate summary (totals, direct counts, channel
  counts, user/team assignee counts) and a batch, shard-safe message count for
  the loaded page.
- Rebuilt the sidebar toolbar, six-option filter menu with nested submenus,
  summary line, amber unassigned shortcut, applied-filter chips, and the
  enriched conversation row.
- Localized all new strings in `en`, `es`, `pt-BR`, `pt-PT` and localized the
  custom date-range calendar.

Deviations are listed below.

## Files Changed

1. `apps/builder/src/features/conversations/schema/query.ts` — ticket filter fields and validated created-at range.
2. `apps/builder/src/features/conversations/queries/build-conversation-where.ts` — AND-composed ticket predicates, range resolution, and summary variants.
3. `apps/builder/src/features/conversations/queries/list-conversations.query.ts` — user-derived mine scope, summary fetch, `messageCount` enrichment on list and find.
4. `apps/builder/src/features/conversations/schema/resource.ts` — `messageCount` on items and `summary` on the list response.
5. `apps/builder/src/features/conversations/conversation-filter.tsx` — six-option menu, submenus, counts, accessible roles, localized range calendar, separate advanced-filter button.
6. `apps/builder/src/features/conversations/conversation-status-filter.tsx` — secondary "Status filters" menu restoring archived/follow-up/blocked/no-agent-reply tags.
7. `apps/builder/src/features/conversations/conversation-list.tsx` — summary line, unassigned shortcut, chips (ticket filters + status tags), clear-all, layout-preserving Virtuoso.
8. `apps/builder/src/features/conversations/conversation-item.tsx` — enriched row (channel badge/pill, unread treatment, age, assignee pill, message count, selected state).
9. `apps/builder/src/features/conversations/utils/inbox-labels.ts` — exhaustive channel/date/status label maps.
10. `apps/builder/src/features/conversations/utils/date-fns-locale.ts` — app locale → date-fns locale for the calendar.
11. `apps/builder/src/features/chat/store/chat-store.ts` — `conversationSummary`, first-page replacement, unread-filter row removal and count decrement, debounced `refreshConversationSummary`.
12. `apps/builder/src/features/chat/chat-realtime.tsx` — summary refresh on messageCreated / conversationCreated / conversationAssigned.
13. `apps/builder/src/features/conversations/api/private.ts` — `getConversationFilterSummaryAuthenticatedAPI` procedure.
14. `packages/business/src/conversation/service.ts` — `getFilterSummary` aggregate reads.
15. `packages/database/src/client.ts` — exported `resolveRelationsFilter` for aggregate/join queries.
16. `packages/database/src/repositories/message/message-repository.ts` — `countByConversationIds` contract.
17. `packages/database/src/sharding/message/repository/sharded-message-repository.ts` — shard-wide grouped count with complete-result failure.
18. `apps/builder/messages/{en,es,pt-BR,pt-PT}.json` — `conversationInbox` namespace.
19. `apps/builder/__tests__/chat-store.test.ts` — summary lifecycle, unread-filter row removal, debounced refresh.
20. `apps/builder/__tests__/list-conversations-query.test.ts` — summary/message-count enrichment and summary endpoint contract.
21. `apps/builder/__tests__/list-conversations-ad-referral.test.ts` — mocks updated for the new query dependencies.
22. `apps/builder/src/features/conversations/queries/__tests__/list-conversations.query.test.ts` — filter predicate coverage.
23. `packages/database/__tests__/sharded-message-repository.test.ts` — cross-shard count, workspace scope, write shard, complete-result failure.
24. `spec/feature/15860/{spec,plan,task}.md` and `docs/context/feature/conversation-inbox-filters.md` — iteration artifacts.

The inbox filter work itself has no migration, seeder, dependency, or schema
change. The later Sysbrazo ticket-context extension adds migration
`20261112192850_sysbrazo-ticket-context`.

## Tests Run

- `pnpm exec vitest run __tests__/sharded-message-repository.test.ts` (database): PASSED — 46 tests.
- `pnpm --filter @chatbotx.io/database test`: PASSED — 31 files / 548 tests.
- `pnpm exec vitest run __tests__/chat-store.test.ts __tests__/list-conversations-query.test.ts src/features/conversations/queries/__tests__/list-conversations.query.test.ts` (builder): PASSED — 33 tests.
- `pnpm --filter @chatbotx.io/database check-types`: PASSED.
- `pnpm --filter @chatbotx.io/business check-types`: PASSED.
- `pnpm --filter builder check-types`: PASSED.
- Ultracite over every touched file: PASSED.
- `pnpm lint`: PASSED (includes `i18n:check` for the four locales).
- `pnpm --filter builder test`: PASSED — 381 files / 2481 tests. The calendar
  fixtures now use local calendar dates, so they remain stable outside UTC.
- Sysbrazo context extension: `pnpm lint`, database/business/builder/worker
  typechecks, builder ticket-query suites (19 tests), and worker confirmation
  suites (12 tests) passed. Migration
  `20261112192850_sysbrazo-ticket-context` was generated, inspected, and
  applied to the local database.

## Deviations from Plan

1. **Relations filter resolution.** The plan expected a public export from
   `packages/database/src/client.ts`; implemented as exporting the existing
   `resolveRelationsFilter` rather than a new helper. A bare
   `relationsFilterToSQL(table, where)` call compiles but fails at runtime for
   these wheres because they always contain relation filters.
2. **Summary variant construction.** Instead of six hand-written where
   builders, `buildConversationFilterSummaryWheres` derives each variant from
   the same input with an `omitTicketFilters` list. Same semantics, one code
   path.
3. **Channel label map location.** Labels live in a dedicated exhaustive map
   rather than inline switches, so a new `ChannelType` fails to compile.
4. **Advanced contact filters.** Kept as a separate icon button next to the
   filter trigger, per the approved decision; the six-option menu stays exactly
   six entries.
5. **Localized calendar.** Added a date-fns locale map for the four supported
   app locales; DayPicker defaults to en-US otherwise.
6. **Status filters kept as a secondary menu.** The approved decision was a
   separate button instead of expanding the six-option menu. Implemented as
   `ConversationStatusFilter` ("Status filters") next to the advanced filter,
   reusing the existing `tags` request field.
7. **Realtime summary.** Added a summary-only endpoint plus a debounced store
   action (1.5s) triggered by `messageCreated` / `conversationCreated` /
   `conversationAssigned`. The list is not reloaded, so rows never move.

## Visual refactor (Figma)

The reference in the ticket was replaced by `YkSeUiRk5ZobmfgG90EP31` (node
`55:2290`, frames A-01…A-05). The inbox was restyled against it:

- Filter card, 44px options, counter pills, selected-row tint, 18px checkbox and
  radio rows, 44px triggers with the 18px counter badge.
- Summary line replaced by the applied-filter row when filters are active;
  unassigned shortcut as an amber 19px chip; `Limpiar` as a text link.
- Rows: 12px radius, per-state background/border, 48px avatar, 24px channel
  badge with a white ring, ISO country flag, 15/13/12px type scale, 19px chips,
  message count.
- Channel text pill removed from rows (the avatar badge carries the channel).

**“Novedad conocida” now uses the existing 24-hour conversation context.** A
confirmed `document_id` creates `ConversationSysbrazoClientContext`; every
incoming message renews it for 24 hours. Confirmation now snapshots
`GET /api/botmaker/client/{clientId}/tickets` onto that context (open-ticket
count/IDs, open/massive flags, verification and timestamp). Inbox rows expose
only that display-safe snapshot, add the ticket/massive bands and chip, and
filter/count only active verified contexts. No contact-global document lookup,
activity heuristic, worker sweep, or backfill is used.

## Subagents Executed

None. Work was done directly in the parent session.

## Feedback round 2026-11-17 (journal 69301)

Applied the eight QA adjustments, using the screenshots attached to the ticket:

1. Country flag and brand channel badge on the avatar (`webchat` → globe).
2. Light-green background and strong green border for the conversation the
   agent is inside.
3. Pending: avatar colour ramp and waiting-time format depend on #15917.
4. Abbreviated agent name, amber "Sin asignar" when nobody owns it.
5. Ticket chip next to the agent (`#64933` / `Tickets N`) is a link to the
   tickets section; with one ticket it points at that row.
6. Top band per condition (`Ticket abierto #…` blue, `Masivo #…` pink) plus the
   gray card for a single open ticket; the band number is a link too.
7. Read conversations render the message icon filled sky blue; unread keeps the
   gray outline. Read-on-reply is pending #15917.
8. "Novedad conocida" with two direct options, "Filtrar por" title, and the
   three new filters: WhatsApp number, bot, and support queue. Selected options
   use the light-green fill.

New files: `components/localized-emoji-picker.tsx` (localized emoji picker reused
by the chat composer and both Tiptap editors),
`contacts/sysbrazo-panel/ticket-anchors.ts` (shared ticket section/row ids), and
the three in-app tests for the filter menu, the row, and the picker.

`whatsappInboxId` filters `contactInboxes` by channel and inbox id: a
conversation has no inbox column, so this carries the same precision as the
existing channel filter.

## Next Steps / Blockers

1. #15917 (still `New`) owns the waiting-time configuration: avatar colours, its
   dot, and the `m:ss` / `h:mm:ss` / `d hh:mm:ss` formats, plus the "marcar como
   leída solo cuando el agente responde" switch. Nothing is hardcoded until it
   exists.
2. The snapshot carries open-ticket display ids but not which one is massive and
   no ticket URLs. Guessing an id for a massive incident with several open
   tickets, or linking to an external ticket, needs a snapshot column and an
   approved migration.
3. `conversationUpdated` (archive / follow-up / read status) still does not
   refresh the summary in realtime.
4. Manual QA against the screenshots attached to journal 69301 (spacing, band
   colours, link target, submenu widths, RTL). No browser-level verification was
   possible from this session.

## How to Test

Automated:

```bash
pnpm --filter @chatbotx.io/database test
pnpm --filter @chatbotx.io/database check-types
pnpm --filter @chatbotx.io/business check-types
pnpm --filter builder check-types
cd apps/builder && pnpm exec vitest run \
  __tests__/chat-store.test.ts \
  __tests__/list-conversations-query.test.ts \
  src/features/conversations/queries/__tests__/list-conversations.query.test.ts
```

Manual (`pnpm --filter builder dev`, open the inbox):

1. Toolbar shows the bot-category selector, search, new contact, the six-option
   filter button, and the advanced-filter button.
2. Summary shows the total; the amber "n sin asignar" chip appears when
   unassigned conversations exist and no ticket filter is active.
3. Toggle Sin leer / Mías / Sin asignar: counts match the resulting lists, one
   chip per criterion appears, and the filter button turns green with a badge.
4. Por canal: select two channels, confirm one chip per channel and that the
   list is the OR of both channels.
5. Por agente: search an agent, select it, confirm the pill and chip.
6. Por fecha de ingreso: pick a preset, then a custom range; confirm the
   calendar renders in the active language and the boundary days are included.
7. Mías + Sin asignar together returns zero rows (documented AND behavior).
8. Mark a conversation as read while Sin leer is active: the row disappears and
   the summary counts drop by one.
9. "Limpiar" removes every ticket filter and restores the unfiltered list and
   summary; the advanced contact filter is untouched.
10. Verify selection, deep-link (`?conversationId=`), create-contact, search, and
    cursor loading still work.
