# Task checklist: Conversation Inbox Channel, Assignee, and Filters

1. [x] Owner: feature-integration. Extend the conversation-list request and chat-store filter state, then compose ticket filters with the existing predicates. Preserve legacy request fields and derive Mías from the authenticated user. Reference: `plan.md` sections 1 and 3.
2. [x] Owner: feature-integration. Add workspace-scoped aggregate filter metadata and a batch, complete-result message count across shards. Enrich the list response without adding a migration. Reference: `plan.md` section 2.
3. [x] Owner: feature-integration. Rebuild the sidebar toolbar, filter menus, summary, chips, and conversation rows to match the approved visual reference while retaining existing selection, search, create-contact, and virtualized loading behavior. Reference: `plan.md` section 3.
4. [x] Owner: parent. Add focused query, store/component, and message-repository coverage; run the approved lint, typecheck, and test gates. Add translations and complete the feature context document. Reference: `plan.md` section 4.

## Completion criteria

- [x] All checklist items are complete.
- [x] `pnpm lint` passes.
- [x] `pnpm --filter @chatbotx.io/database check-types` passes.
- [x] `pnpm --filter builder check-types` passes.
- [x] `pnpm --filter @chatbotx.io/database test` passes.
- [ ] `pnpm --filter builder test` passes.
- [x] `docs/context/feature/conversation-inbox-filters.md` and `spec/feature/15860/context.md` document the completed iteration.

## Notes

- `pnpm --filter builder test`: 2472 passed, 3 failed. The 3 failures are the
  pre-existing `__tests__/broadcasts-calendar.test.tsx` cases (a file untouched
  by this iteration). Every conversation/inbox suite passes.
