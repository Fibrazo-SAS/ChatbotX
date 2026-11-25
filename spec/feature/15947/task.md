# Tasks: Take a chat handled by another agent

## Status and execution boundary

The specification and [plan.md](plan.md), including the D7 revision, are approved. The user authorized the scoped local implementation, branch creation, checks, and the builder build on 2026-11-24. Manual two-user QA remains pending review.

Approving the plan authorizes the scoped local changes and verification below. It does not authorize Git operations, database migrations, service startup, real provider sends, production access, or implementing #15939/#15945.

Owner labels describe responsibility. They do not indicate that a subagent has been launched.

## Ordered checklist

- [x] T00: Capture the ticket, design, prototype, and current-code baseline.
  - Owner: `parent`
  - References: [specification](spec.md), [ticket](https://redmine.fibrazo.com.co/issues/15947), [plan approach](plan.md#approach).
  - Deliverable: `spec.md`, `plan.md`, and this checklist; no application changes.

- [x] T01: Add the pure ownership helpers and unit tests.
  - Owner: `feature-integration`
  - References: [ownership helpers](plan.md#ownership-helpers), [D1](plan.md#resolved-decisions), [D5](plan.md#resolved-decisions).
  - Files: `apps/builder/src/features/conversations/utils/assignment.ts`, `apps/builder/src/features/conversations/utils/__tests__/assignment.test.ts`.
  - Deliverable: `resolveConversationAssignment`, `resolveTakeChatIntent`, `shouldRecordTakeoverNotice`; tests for mine, another user, team, unassigned, and self-initiated assignment.

- [x] T02: Add the realtime actor and the takeover notice state.
  - Owner: `feature-integration`
  - References: [D7 revision](plan.md#why-d7-is-revised), [realtime takeover notice](plan.md#realtime-takeover-notice).
  - Files: `packages/partysocket-config/src/schemas.ts`, `packages/business/src/conversation/service.ts`, `apps/builder/src/features/chat/store/chat-store.ts`, `apps/builder/src/features/chat/chat-realtime.tsx`.
  - Deliverable: optional `assignedBy` in `conversationAssigned`; `assignmentNotices` and `applyConversationAssignment` in the store; `setAssignee` clears the active notice; the realtime handler passes the event and current user id.
  - Tests: store or helper tests for notice creation, preservation, and clearing.

- [x] T03: Add the blocked composer bar and gate.
  - Owner: `feature-integration`
  - References: [composer gate](plan.md#composer-gate), [R1](spec.md#r1-blocked-composer).
  - Files: `apps/builder/src/features/messages/components/assigned-agent-bar.tsx`, `apps/builder/src/features/messages/components/message-composer.tsx`, `apps/builder/src/features/chat/chat-layout.tsx`, `apps/builder/src/features/messages/components/__tests__/assigned-agent-bar.test.tsx`, `apps/builder/src/features/messages/components/__tests__/message-composer.test.tsx`, `apps/builder/__tests__/chat-layout-panels.test.tsx`.
  - Deliverable: another-user conversations render the bar and no composer controls; mine, team, and unassigned render `MessageInput`; generic vs. takeover copy; existing layout test updated to mock `message-composer`.

- [x] T04: Add the take action, confirmation dialog, header button, and menu item.
  - Owner: `feature-integration`
  - References: [take action](plan.md#take-action), [header and menu integration](plan.md#header-and-menu-integration), [R2-R4](spec.md#r2-header-entry-point).
  - Files: `apps/builder/src/features/conversations/components/take-chat-action.tsx`, `apps/builder/src/features/messages/message-head.tsx`, `apps/builder/src/features/conversations/conversation-action.tsx`.
  - Deliverable: one shared action component with a render-trigger contract; primary header button; «Atención» group and item; confirmation dialog only for another user; direct take for team/unassigned; success toast; no new server action.

- [x] T05: Update the selector labels and all translations.
  - Owner: `feature-integration`
  - References: [selector label](plan.md#selector-label), [R8](spec.md#r8-internationalization), [copy](spec.md#copy-spanish-reference).
  - Files: `apps/builder/messages/en.json`, `apps/builder/messages/es.json`, `apps/builder/messages/pt-BR.json`, `apps/builder/messages/pt-PT.json`.
  - Deliverable: `takeChat` namespace in all four locales; `assignAdmin.assignedToMe` and `assignAdmin.assignedTo` values updated; no hardcoded UI strings.

- [x] T06: Add the server-side send and retry guards.
  - Owner: `feature-integration`
  - References: [server guard](plan.md#server-guard), [R7](spec.md#r7-server-side-enforcement), [D2/D8](plan.md#resolved-decisions).
  - Files: `apps/builder/src/features/messages/utils/assignment-guard.ts`, `apps/builder/src/features/messages/utils/__tests__/assignment-guard.test.ts`, `apps/builder/src/features/messages/actions/create-message.action.ts`, `apps/builder/src/features/messages/actions/retry-message.action.ts`, `apps/builder/__tests__/retry-message-action.test.ts`.
  - Deliverable: `assertAdvisorCanSend` throws before persistence, uploads, claims, or queueing; `createMessageAction` and `retryMessageAction` call it; `retryMessage` receives `ctx.user.id`; the localized error mapping is wired into the composer and retry error handlers.
  - Tests: self, another user, team, and unassigned; assert the code and HTTP status.

- [x] T07: Run the focused verification suite.
  - Owner: `debug-specialist`
  - References: [verification](plan.md#verification).
  - Deliverable:
    - `pnpm --filter builder check-types`
    - `pnpm --filter builder lint`
    - targeted Vitest for the new helper, guard, bar, composer, and layout tests
    - record the exact commands and results in `context.md`.

- [ ] T08: Run the manual two-user QA.
  - Owner: `parent`
  - References: [manual QA](spec.md#manual-qa), [plan manual QA](plan.md#manual-qa).
  - Deliverable: the ten-step script with pass/fail notes, including unassigned and team-assigned chats, reload behavior, the previous-advisor takeover bar, the customer-visible check, the selector labels, and the summary counters.
  - Boundary: no production access, no real customer messages, no migration.

- [ ] T09: Close the iteration.
  - Owner: `parent`
  - References: [docs](plan.md#files-affected).
  - Deliverable: `docs/context/feature/conversation-assignment.md` and `spec/feature/15947/context.md` with:
    - what was done vs. the plan;
    - files changed;
    - automated and manual verification results;
    - deviations, including the D7 revision and its outcome;
    - residual risks and follow-ups for #15939/#15945/#15954.

- [ ] T10: Report the result and stop before Git operations.
  - Owner: `parent`
  - Deliverable: a concise implementation summary and the exact verification output. Do not stage, commit, push, open a PR, or change Redmine status without a separate explicit approval.

## Verification matrix

| Requirement | Automated coverage | Manual coverage |
| --- | --- | --- |
| Another user blocks the composer | `message-composer.test.tsx`, `assignment.test.ts` | QA step 1 |
| Mine/team/unassigned keep the composer | `message-composer.test.tsx`, `assignment.test.ts` | QA steps 5-6 |
| «Tomar chat» in header and menu | `message-composer.test.tsx` does not cover the header/menu; the take-intent helper is covered | QA steps 1-3 |
| Confirmation dialog and cancel | take-intent helper; component rendering during implementation if the harness permits | QA steps 2-3 |
| Take action updates ownership | action integration is exercised manually | QA step 3 |
| Previous-advisor takeover bar | store/helper tests | QA steps 3-4 |
| Server guard for send | `assignment-guard.test.ts` | QA step 1 (UI blocks) plus direct-action test if feasible |
| Server guard for retry | `assignment-guard.test.ts` | QA step 1 (UI blocks) plus direct-action test if feasible |
| i18n completeness | `pnpm --filter builder lint` | QA copy review |
| Customer unchanged | not automatable in this scope | QA step 7 |
