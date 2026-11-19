# Tasks: Quick Replies Editor and Chat Shortcut

The plan is approved for implementation. Migration application and any live-data cleanup remain separate approval gates.

1. [x] **Owner: parent** — Confirm plan approval and the legacy-row display treatment in `plan.md` (Open questions). Record deferred team-edit permissions as a follow-up; do not invent an access role.
2. [x] **Owner: database-schema** — Inspect legacy shortcut collisions and prepare schema + migration for the fields in `plan.md` step 1. Review migration SQL and stop if it would rewrite existing ownership or require data cleanup. Do not run `db:migrate` without a separate approval.
3. [x] **Owner: feature-integration** — Implement saved-reply business-service access boundaries, caller identity, token API behavior and shortcut uniqueness from `plan.md` steps 2–3; test member, owner, token and concurrent operations.
4. [x] **Owner: feature-integration** — Update manager/editor, translated copy and field validation from `spec.md` (Manager and scope; Editor) and `plan.md` step 4. Add component tests for limits, invalid images, shortcuts and formatting persistence.
5. [x] **Owner: feature-integration** — Implement slash menu, manager-tab navigation and conversation-bound staged composer drafts from `spec.md` (Slash menu in chat) and `plan.md` step 5; verify selection never sends immediately.
6. [x] **Owner: feature-integration** — Complete WhatsApp image-caption send, formatted text conversion and window guard from `spec.md` (Sending) and `plan.md` step 6. Test exactly two messages, partial failures and unchanged generic media sends.
7. [x] **Owner: parent** — Run the approved lint, typecheck, targeted tests and coverage gate from `plan.md` step 7; document gaps and request approval if a broader change is required.
8. [x] **Owner: parent** — Update `docs/context/feature/quick-replies.md` and write `spec/feature/15858/context.md` with files, validation and remaining permission follow-up when the iteration closes.
9. [x] **Owner: feature-integration** — Apply the Redmine journal 69235 refinements to the manager, inline editor, image preview, translated feedback, and history controls; retain the approved scope and sending behavior.
10. [ ] **Owner: parent** — Verify the 2026-11-17 creator-only deletion follow-up, legacy shortcut matching, rejected-image recovery and counter placement. Formatted-message delivery remains a separate follow-up requiring a plan.
11. [ ] **Owner: parent** — Approve and implement the formatted delivery follow-up in `plan.md` (WhatsApp markers rendered from `textDocument`), preserving advisor edits and the plain-text path for other channels.
12. [x] **Owner: parent** — Add the explicit `manageSavedReplies` member permission (superAdmin implies it) so creator-only deletion can extend to shared and legacy replies without exposing personal replies of other users.
13. [x] **Owner: feature-integration** — Implement formatted delivery from `textDocument` (`packages/business/src/saved-reply/format.ts`) for WhatsApp, keep plain text for other channels, and preserve advisor edits. Manual WhatsApp send remains to be confirmed.
14. [x] **Owner: feature-integration** — Send the saved reply's final text as the Telegram photo caption and render the image before that text in the history; keep ordinary message rendering and two-part sends unchanged.

## Completion criteria

- [x] The ticket's editor, shortcut, chat and WhatsApp acceptance criteria are tested.
- [x] Existing saved replies and unrelated message sends retain their behavior.
- [x] Lint, affected typechecks, tests and coverage gate pass or any blocked step is reported accurately.
- [x] Documentation and iteration context are written after validation.

## Applied

- Migration `packages/database/drizzle/20261111151657_saved_reply_scopes/` applied with explicit approval. The duplicate-shortcut preflight found no collisions, so no legacy data was rewritten.
- Deferred follow-up: role-based permissions for editing team replies.
