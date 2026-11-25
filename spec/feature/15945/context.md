# Context: Transfer a chat to a specific advisor

## Scope and approval

The user approved the specification/plan and then requested implementation. The Spanish explanation is in the conversation; only the English specification is stored. No `spec.es.md` was created.

Implementation includes the transfer dialog, conversation-scoped transfer/take actions, eligible-advisor counts, assignment events and recipient notices, filtered inbox reconciliation, retained blocked detail, selector restrictions, and translations in all four builder locales.

Individual header/menu taking now affects one conversation, as approved in specification D3. Generic contact-wide/bulk assignment and public workspace-token APIs are unchanged.

## Files changed

- Builder conversation actions: new advisor-list, transfer, and take actions; scoped schemas; `TransferChatAction`; attention menu; `TakeChatAction`; assignee selector.
- Business: new `packages/business/src/conversation/advisor-assignment.ts`; shared assignment publication in `conversation/service.ts`.
- Realtime: optional `assignmentKind`/`eventId` fields in `packages/partysocket-config/src/schemas.ts`; recipient notice in the builder adapter.
- Inbox state: `chat-store.ts`, new `chat-store-selectors.ts`, chat layout, and detail consumers in messages, contacts, notes, saved replies, and flow selection.
- Private membership endpoint and the existing list query's internal ID-restricted mode.
- Builder locales: `en`, `es`, `pt-BR`, and `pt-PT`.
- Tests: transfer UI/actions/realtime, assignment store, detail selectors, composer, targeted list query, take regression, and business transitions/publication.
- Documentation: `docs/context/feature/conversation-assignment.md`, `conversation-inbox-filters.md`, and this ticket's SDD records.

## Verification

Tests use mocked persistence/queues and explicit dead-end PostgreSQL, Redis, and S3 URLs on `127.0.0.1:1`. No development `.env` wrapper, migration, service startup, or real provider request was used.

Completed checks at this checkpoint:

- `pnpm lint`: passed, including translation consistency and shared-instruction checks.
- `pnpm --filter builder check-types`: passed.
- `pnpm --filter @chatbotx.io/business check-types`: passed with an 8 GB Node heap.
- `pnpm --filter @chatbotx.io/partysocket-config check-types`: passed.
- Focused builder behavior/regression run before the final retry-control changes: 9 files, 110 tests passed. The subsequent store/take/transfer regression run passed 84 tests in 4 files.
- Focused business transition/service run: 2 files, 21 tests passed.
- Partysocket contract suite: 1 test passed.
- Builder scoped coverage: 41 tests passed; 91.3% lines, 86.66% branches, 86.11% functions, 91.51% statements across the selected action/dialog/detail-selector/composer files.
- Business scoped coverage of `advisor-assignment.ts`: 16 tests passed; 100% lines/functions/statements and 97.82% branches.
- Coverage thresholds remained enabled. Coverage was scoped explicitly; these figures are not whole-workspace coverage.

The final complete suite runs passed:

- Builder: 420 files, 2,807 tests.
- Business: 154 files, 1,725 tests.

The earlier complete run passed 2,797 builder tests and 1,723 business tests. The increase comes from the race-recovery regression tests added after the review.

The first UI test attempt exposed missing jsdom `PointerEvent` support; the test now supplies a local pointer-event stub. An initial type check found a nullable advisor name and two resource-projection mismatches; those were fixed and the three workspace type checks rerun successfully. A coverage run caught 77.77% function coverage after adding recovery callbacks; tests for offline recovery and reconciliation failures raised it above the configured 80% threshold without changing the threshold.

## Implementation details and deviations

- Conditional ownership updates match workspace, conversation ID, and both expected assignment fields. Assignment side effects start after the owned transaction commits.
- A transition-specific notification job ID allows a later legitimate transfer to the same advisor. Duplicate/failed conditional updates do not publish another transition.
- Realtime recipient notices do not depend on a row being loaded. A bounded event-ID set suppresses duplicate notices.
- The new private membership read reuses server filters. This endpoint and the business helper module are additional files within the approved outcome.
- Membership requests are coalesced per store and workspace. Per-conversation mutation versions refetch dirty targets after processing unaffected batches. At most two immediate passes run; remaining dirty IDs are deferred by 250 ms. A transport failure retains work for the next explicit event/reconnect instead of retrying in a tight loop. Filter/reset epochs reject previous-view responses.
- Assignment-only refreshes update ownership projections, preserve newer messages, and reject responses superseded by a newer assignment. Take rejection and uncertain-result paths refresh ownership and then reconcile membership.
- The selector is read-only for any other-advisor assignment, including after reload when transfer context is unavailable. This prevents bypassing the explicit take operation.
- The approved sender copy confirms assignment, not receipt of a best-effort notification.
- Existing provider send authorization still checks at request validation. Messages already accepted before a transfer are not cancelled.
- The advisor's transfer-specific notice is session-local; generic ownership blocking remains after reload.

## Read-only subagents

- `Diseñar transiciones y pruebas`: verified schemas, permissions, conditional update predicates, post-commit publication, notification job IDs, and isolated business test patterns.
- `Revisar estado de bandejas`: identified detail readers, first-page reconciliation limits, and the subsequent-message reinsertion path.
- `Revisar seguridad del cambio`: identified unrelated-assignment cancellation, stale membership snapshots, and missing take-failure recovery. A follow-up identified unbounded recursive retries. These were fixed with per-target versions, recovery reads, a coalesced bounded membership queue, and regression tests. No new authorization bypass was found.

Subagents did not edit the shared worktree or perform Git operations.

## Remaining manual QA

No browser/service session was started. The transfer-specific Figma screenshot could not be retrieved because the account's tool limit was reached. The supplied prototype depicts taking a chat, so exact transfer-dialog visual matching is unverified.

With two authorized test advisors:

1. Open a chat assigned to advisor A. Confirm that B's initials/name and server count appear in the transfer dialog.
2. Search B, select one recipient, cancel once, reopen, and confirm transfer.
3. In A's "Mías" inbox, verify row removal while the same detail remains open, names B, and has no editable/send controls.
4. In B's matching inbox, verify insertion and one assignment notice, including when the chat was not on the loaded page.
5. Confirm an all-conversations view retains a matching row.
6. Use the header take button, then repeat using the attention-menu take entry. Check confirmation and ownership/composer behavior.
7. Verify another conversation for the same contact is unchanged.
8. Exercise a stale transfer, reconnect, repeated legitimate transfer, and a message arriving after transfer. Confirm no unintended row reinsertion.
9. Verify an expired provider messaging window remains closed after taking.

Persistent test-data changes, service startup, real provider sends, and production access require separate authorization. No commit or push is authorized.
