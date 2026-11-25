# Implementation plan: Transfer a chat to a specific advisor

## References and approval

- Specification: [spec.md](spec.md)
- Ticket: https://redmine.fibrazo.com.co/issues/15945
- Existing assignment behavior: [conversation-assignment.md](../../../docs/context/feature/conversation-assignment.md)
- Existing inbox behavior: [conversation-inbox-filters.md](../../../docs/context/feature/conversation-inbox-filters.md)
- Related implementation: [#15947 plan](../15947/plan.md)

Status: implementation approved by the user: "esta perfecto empiza con la implementacion".

The user first authorized `spec.md` and `plan.md`, then approved implementation. The Spanish explanation stays in the conversation; no `spec.es.md` is created.

Approving this implementation plan will authorize the scoped local code, tests, translations, and documentation work. It will not authorize staging, committing, pushing, migrations against persistent data, service startup, real provider sends, or production access.

## Confirmed starting point

- `assignConversationAction` validates the recipient's workspace membership, derives the actor from authentication, and assigns every conversation matching the supplied contact IDs.
- `conversationService.updateAssignment` updates ownership, invalidates cache, publishes assignment events, and enqueues push notifications for another assigned user. Notification enqueue errors are logged and swallowed.
- `TakeChatAction` uses that contact-wide action from the header and attention menu.
- `MessageComposer` blocks the editor when another user owns the chat. `assertAdvisorCanSend` protects authenticated builder message creation and retries.
- `ChatRealtime` applies assignment changes and refreshes counters. The current assignment branch does not show a recipient toast.
- The store patches already-loaded conversations. Its assignment handler does not add missing recipient rows or remove rows that stop matching personal filters.
- `ChatLayout` derives the open detail from the same `conversations` array, so removing a transferred row can also clear the required blocked detail.
- `conversationService.getFilterSummary` already has grouped assignee counts.
- The push handler exits without sending if Expo is unavailable or the recipient has no device tokens.

## Approved decisions

1. Transfer one conversation by ID. Make individual header/menu taking conversation-scoped as well; leave generic contact/bulk assignment and public APIs unchanged. This revises the individual take scope from #15947.
2. Use non-archived, workspace-scoped assigned conversations for advisor workload counts, independent of the sender's filters.
3. Add an in-app recipient notice and retain existing eligible push delivery.
4. Use truthful fallback copy when notification receipt cannot be demonstrated, as described in specification D6. Exact unconditional "Recibió un aviso." copy is not supported by the current transports.
5. Keep the sender's authorized detail open after it leaves the filtered inbox, and prevent the assignee selector from bypassing the explicit take operation in that state.

## Implementation approach

### 1. Advisor query and workload counts

Add a workspace-authenticated server action for the transfer dialog. Its implementation calls business services and returns advisor ID, display name, initials/avatar data where available, and assigned-chat count.

Validate the workspace member's existing access. Return other eligible advisors only. Use the existing aggregate query patterns; add a narrow grouped business query if the current filter-summary contract cannot supply the specified counts without unrelated filter dependencies. Return zero for members with no conversations.

Fetch when the dialog opens. Keep count loading and count failure distinct from a legitimate zero. Search the returned eligible names in the UI. Revalidate recipient eligibility on submission.

Owner: `feature-integration`. References: CA-01, CA-02, D1, D2.

### 2. Conversation-scoped transfer and take

Add separate workspace-authenticated transfer and take actions. Proposed filenames are listed below; these files do not exist yet.

Transfer input contains the source conversation ID and recipient user ID. The server derives the actor and expected owner from the session. Take input identifies the source conversation and the assignment the advisor reviewed, including team/unassigned state where applicable.

Add business methods for the single-conversation transitions:

- Read the conversation and validate the actor/recipient within the authorized workspace.
- Apply a conditional ownership update with both conversation ID and workspace ID, matching the expected assignment.
- Transfer requires the current user to be the owner; take keeps the existing confirmation/direct-take rules.
- Treat a zero-row update as stale ownership and return a localized conflict.
- Assign the target user and clear team assignment together.
- Publish cache invalidation, assignment events, analytics/domain events, and eligible notification work only for the successful transition.

Reuse the existing assignment-side-effect code through the smallest shared helper needed. Keep the existing contact-wide entry points unchanged. Do not publish an event for an uncommitted or rejected transition.

For repeated transfers, check that a retained push job with the current conversation/user job ID cannot suppress a new legitimate assignment notification. Distinguish a new transfer from a duplicate submission without redesigning unrelated notification jobs.

Owner: `parent`. References: CA-03, CA-06, D1, D3, D4.

### 3. Transfer dialog and attention-menu integration

Add a transfer action/dialog component beside `TakeChatAction`. Use existing shared dialog, search input, avatar, radio-selection, and button components.

Keep the modal mounted when opened from the dropdown. Focus the search field, support keyboard selection and Escape, and restore focus on close. Preserve the current builder layout and other menu operations.

Implement the requested labels, single selection, dynamic confirmation text, empty result, unavailable data, pending state, cancel, and localized errors. Disable repeated submission and reject a response for a different source conversation.

Update local ownership only after confirmed server success. Close the dialog and show the sender's transfer toast. A rejected action leaves ownership unchanged and refreshes the source assignment.

Owner: `feature-integration`. References: CA-01, CA-02, CA-04.

### 4. Assignment events, recipient notice, and inbox reconciliation

Reuse `conversationAssigned` and its existing `assignedBy`. If transfer-specific labeling and event deduplication require more information, extend the event with optional transfer metadata and a per-transition event identifier. Older events must remain valid.

Handle a transfer notice for the authenticated recipient even when the conversation is not already in the loaded list. Duplicate delivery of the same transition must not produce repeated toasts.

Reconcile inbox membership against the current authenticated filters:

- Remove the sender's transferred row from "Mías".
- Fetch/add the recipient's conversation when it belongs in the current inbox.
- Keep rows visible in all-conversations views when they still match.
- Refresh aggregate counts on both sides.
- Reconcile assignment and list membership after reconnect.

Store the open conversation separately from filtered-list membership, using the smallest adjustment to the current store/layout. A retained detail must still be workspace-scoped and subject to existing server visibility rules. Do not insert an out-of-filter row solely to keep the composer mounted.

Owner: `parent`. References: CA-03, CA-04, CA-05, D5, D6, D7.

### 5. Composer, selector, and explicit take

Extend assignment notices to distinguish a local transfer from another advisor taking the chat. Retain the transfer-specific notice during the page session while the target remains the responsible advisor. Clear it when ownership changes, the chat is taken back, the conversation is deleted, or the store resets.

Render the transfer-specific blocked title/body in `MessageComposer`; retain the existing generic fallback after reload. Do not mount editable or send controls in the blocked area.

Prevent the generic assignee selector from providing self-assignment or unassignment as a bypass in this state. The header and attention-menu "Tomar chat" controls use the same conversation-scoped action from step 2.

Preserve the server send/retry guards and provider-window restrictions. Already-accepted messages are outside cancellation scope.

Owner: `feature-integration`. References: CA-05, CA-06, D3, D5.

### 6. Translations and tests

Add a transfer namespace where needed and reuse existing common/assignment keys. Update `en`, `es`, `pt-BR`, and `pt-PT` together. Preserve logical-direction styling and the shared builder component patterns.

Add automated tests for:

- Search, one selection, counts including zero, loading/failure, cancellation, and the real dropdown/dialog lifecycle.
- Invalid/self/cross-workspace recipients, unauthorized actors, stale ownership, and duplicate submission.
- Conditional transfer/take success and failure, workspace scoping, and unchanged sibling conversations for the same contact.
- One set of side effects per successful transition, notification failures, repeated legitimate transfers, and duplicate realtime delivery.
- Sender/recipient inbox membership, counters, missing loaded rows, reconnect, and retained blocked detail.
- Header/menu retaking, selector bypass prevention, composer blocking, saved replies, attachments, retries, and existing #15947 behavior apart from the explicitly revised individual scope.

Place app/service boundary tests under workspace `__tests__` directories. Keep pure helper/component unit tests colocated only when they are owned by that module.

Owner: `debug-specialist`. References: CA-01 through CA-06.

## Files affected

Paths marked "new, proposed" are implementation destinations, not existing symbols.

| Area | Path | Planned work |
| --- | --- | --- |
| Dialog | `apps/builder/src/features/conversations/components/transfer-chat-action.tsx` | New, proposed transfer UI. |
| Advisor query | `apps/builder/src/features/conversations/actions/list-transfer-advisors.action.ts` | New, proposed authenticated list/count action. |
| Transfer action | `apps/builder/src/features/conversations/actions/transfer-conversation.action.ts` | New, proposed single-conversation transfer. |
| Take action | `apps/builder/src/features/conversations/actions/take-conversation.action.ts` | New, proposed single-conversation take. |
| Validation | `apps/builder/src/features/conversations/schema/action.ts` | Add scoped transfer/take schemas. |
| Menu | `apps/builder/src/features/conversations/conversation-action.tsx` | Add transfer item to "Atención". |
| Take UI | `apps/builder/src/features/conversations/components/take-chat-action.tsx` | Use scoped take action; preserve confirmation behavior. |
| Selector | `apps/builder/src/features/conversations/components/update-conversation-assignee.tsx` | Prevent explicit-take bypass in transferred state. |
| Assignment helpers | `apps/builder/src/features/conversations/utils/assignment.ts` | Transfer state and notice decisions. |
| Business rules | `packages/business/src/conversation/service.ts` | Conditional transitions, counts if required, shared side effects. |
| Realtime contract | `packages/partysocket-config/src/schemas.ts` | Optional transfer metadata only if required. |
| Store | `apps/builder/src/features/chat/store/chat-store.ts` | Transfer notices, detail/list separation, and reconciliation. |
| Realtime adapter | `apps/builder/src/features/chat/chat-realtime.tsx` | Recipient notice and filtered inbox updates. |
| Open detail | `apps/builder/src/features/chat/chat-layout.tsx` | Preserve authorized detail after filtered row removal. |
| Composer | `apps/builder/src/features/messages/components/message-composer.tsx` | Transfer-specific blocked copy. |
| Locales | `apps/builder/messages/{en,es,pt-BR,pt-PT}.json` | Matching translated keys. |
| Builder tests | `apps/builder/__tests__/` and existing narrow assignment/composer unit tests | Transfer/take actions, UI, store, and regression tests. |
| Business tests | `packages/business/__tests__/` | Conditional transitions, counts, and side effects. |
| Notification path, conditional | `apps/worker/src/notification/handlers/send-push.ts` and notification job contracts if necessary | Only changes required for the scoped assignment notice. |
| Context docs | `docs/context/feature/conversation-assignment.md` and, if needed, `conversation-inbox-filters.md` | Record the final scope and list/detail behavior. |
| Iteration record, later | `spec/feature/15945/task.md` and `context.md` | Create after the relevant approval/implementation phase. |

## Verification plan

Before commands that can write data, inspect the effective test setup and use mocks or a verified disposable test target. Do not load an unverified persistent database from a development environment file.

Start with tests for the new transition and dialog. Then run the repository gate:

1. `pnpm lint`
2. `pnpm --filter builder check-types`
3. `pnpm --filter @chatbotx.io/business check-types`
4. Type checks for `@chatbotx.io/partysocket-config`, worker, or other workspaces only if touched.
5. Affected builder/business suites and any touched contract/notification suites.
6. Coverage with the configured thresholds enabled; do not bypass the 80% gate.

Manual QA requires two advisors and conversations with separate same-contact threads. Exercise sender "Mías", recipient "Mías", all-conversations views, an already-open recipient chat, a recipient chat absent from the loaded page, both take entry points, cancel/failure, reconnect, and rapid repeated actions. Confirm no provider message is created by the transfer itself.

Actual implementation checks and remaining manual QA are recorded in [context.md](context.md).

## Risk assessment

Overall risk: medium.

- Individual scope differs from the existing contact-wide take behavior. Approval and same-contact sibling regression tests are required.
- Removing a filtered row currently removes its detail. List/detail separation must preserve existing selection, pagination, and visibility behavior.
- Assignment can race with another transfer or take. Conditional updates must reject stale requests before side effects.
- Existing push/realtime delivery is best effort. Success copy must not promise a delivery acknowledgment.
- Optional realtime fields must remain compatible with existing producers and clients.

No migration, new dependency, or new permission is expected. If implementation reveals a need for a materially different outcome or a consequential operation, stop at that boundary and request approval.

## Approval checkpoint

Specification D3 and D6 were approved: conversation-scoped transfer/take and truthful notification copy are the two explicit differences from existing behavior or literal ticket wording.

After plan approval, create `task.md` with ordered owners, implement the approved scope, run local verification, update the context docs, and write `context.md` with actual results. Documentation approval alone does not authorize that implementation phase.
