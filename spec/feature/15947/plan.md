# Implementation plan: Take a chat handled by another agent

## References and approval

- Specification: [spec.md](spec.md)
- Ordered work: [task.md](task.md)
- Ticket: https://redmine.fibrazo.com.co/issues/15947
- Design: https://www.figma.com/design/YkSeUiRk5ZobmfgG90EP31/Chatbotx?node-id=260-3561
- Related: #15945 (transfer) and #15939 (attention menu) are out of scope.

Status: approved on 2026-11-24 ("si apruebo empeiza con todo haz el build y revisamos ok"). The user approved the D7 revision, branch creation, local implementation, checks, and the builder build. Manual two-user QA remains a review checkpoint; no commit, push, migration, service startup, production access, or real provider send is authorized.

Approving this plan authorizes the scoped local changes and verification described here. It does not authorize Git operations, database migrations, service startup, real provider sends, production access, or implementing #15939/#15945.

## Approach

The feature is an assignment rule, not a new message type or channel capability:

1. Derive ownership from the persisted conversation fields and the authenticated user.
2. Block the composer only when another **user** owns the conversation.
3. Reuse the existing assignment action to transfer ownership to the current user.
4. Reuse the existing realtime assignment event to notify the previous advisor.
5. Enforce the same rule on the server for user-initiated sends and retries.
6. Add the UI through the existing shared components and translate every string.

No new table, column, migration, permission key, environment variable, or dependency is proposed.

The user-supplied React prototype is used for copy, hierarchy, and interaction order. The implementation does not port its static data, local `owner` simulation, full page shell, hardcoded colors, or the attention-menu items owned by other tickets.

## Resolved decisions

The specification proposed D1-D13. This plan resolves them as follows. D7 is revised from the specification and needs explicit approval with this plan.

| Decision | Resolution |
| --- | --- |
| D1: Blocking scope | Block only when `assignedUserId` is another user. Unassigned and team-assigned conversations remain writable. |
| D2: Server enforcement | Add the guard to `createMessageAction` and `retryMessageAction` for builder users. API, webchat, bot, flow, and worker sends are unchanged. |
| D3: Takeover notice persistence | Client-session only. After reload, show the generic blocked bar. |
| D4: Take action scope | Reuse `assignConversationAction`, which assigns all conversations of the contact. |
| D5: Confirmation for unassigned/team | No dialog. Take directly. The dialog exists only to warn about displacing another advisor. |
| D6: Team selector wording | «Lo atiende {team}» via the existing `assignAdmin.assignedTo` key. If QA finds the team wording unnatural, keep «Asignada a {team}» for teams in a follow-up. |
| D7: Realtime payload | **Revised:** add optional `assignedBy` to `conversationAssigned`. It distinguishes a takeover from a self-initiated reassignment through the selector and is also useful for #15945. |
| D8: Retry guard | Apply the same ownership guard to retry. A retry is a reply. |
| D9: Blocker order | Evaluate the assignment block before the messaging-window block. After taking, a closed WhatsApp window can still replace the composer. |
| D10: «Tomar chat» visibility | Always visible in the header and menu; disabled when the current advisor owns the chat. |
| D11: Copy source | Use the ticket/Figma copy with neutral pronouns. Do not copy the prototype's redundant A-12 line. |
| D12: Server rejection UX | Show a localized toast when the error is the ownership guard; otherwise show `serverError`. Refresh the conversation state after the rejection. |
| D13: Previous-advisor notification | In-app realtime notice only. No push notification or persistent notification row. |

### Why D7 is revised

The realtime event currently carries only the new `assignedUserId`. The client can detect «was mine → is another user», but it cannot tell whether the current advisor initiated the reassignment through the existing selector or another advisor took the chat. Without the actor, reassigning a chat from the selector would show the current advisor a false «X tomó este chat» notice.

`updateAssignment` already receives `assignedBy`, and `assignedBy` is set to the authenticated user by `assignConversationAction`. Adding it to the event is additive and does not change storage. The takeover notice is recorded only when:

- the previous `assignedUserId` is the current user;
- the next `assignedUserId` is another user;
- `assignedBy` is not the current user.

Older events without `assignedBy` remain readable; the field is optional in the client type.

## Architecture

### Ownership helpers

Add `apps/builder/src/features/conversations/utils/assignment.ts` with pure functions:

- `resolveConversationAssignment(conversation, currentUserId)` returns:
  - `{ kind: "mine" }`
  - `{ kind: "another-user", userId }`
  - `{ kind: "team", teamId }`
  - `{ kind: "unassigned" }`
- `resolveTakeChatIntent(assignment)` returns:
  - `"disabled"` for `mine`
  - `"confirm"` for `another-user`
  - `"take"` for `team` and `unassigned`
- `shouldRecordTakeoverNotice(props)` returns true only for the D7 conditions.

These helpers keep the branching out of the React components and make the rules testable.

### Composer gate

Do not add the block logic inside `MessageInput`. `MessageInput` is already large and composes the form, uploads, media library, emoji picker, quick replies, and messaging-window notices.

Add `apps/builder/src/features/messages/components/message-composer.tsx`:

- It reads the active conversation, `assignmentNotices`, and the session user.
- It resolves the ownership state with the helper.
- For `another-user`, it renders `AssignedAgentBar` instead of `MessageInput`.
- For `mine`, `team`, and `unassigned`, it renders `MessageInput` with the same props.
- It resolves the advisor name from `useContactAssigneeOptions({ autoGroup: false })`, then `assignedUser`, then the translated fallback.
- It chooses the generic or takeover bar from the notice map; a stale notice that no longer matches the assigned user is ignored.

`ChatLayout` replaces `MessageInput` with `MessageComposer` and keeps the same `key`, `onManageQuickReplies`, `onStaged`, and `pendingStage` props. `MessageInput` remains unchanged.

Add `apps/builder/src/features/messages/components/assigned-agent-bar.tsx` as a presentational component with `title` and `body` props. It owns the destructive surface styling and the accessible text structure, not the data resolution.

### Take action

Add `apps/builder/src/features/conversations/components/take-chat-action.tsx`:

- Props: `conversation` and a `renderTrigger` function.
- The render function receives `{ onClick, disabled, isMine, isOther, advisorName }`.
- The component owns the confirmation dialog and the `assignConversationAction` call.
- `requestTakeChat`:
  - returns without action when disabled;
  - opens the dialog when `another-user`;
  - takes directly when `team` or `unassigned`.
- The action uses `contactIds: [conversation.contactId]` and `assignedId: u_<currentUserId>`.
- On success: `setAssignee`, `refreshConversationSummary`, close the dialog, and show the success toast. `setAssignee` also clears the takeover notice for the active conversation.
- On error: keep the dialog open when it is a confirmation, show the server error, and do not update local ownership.
- The dialog uses the shared `Dialog` components, `AlertTriangleIcon`, a pending state, and the copy from the specification.
- No new server action is added.

The header and menu use the same component with different triggers:

- `MessageHead`: a primary `Button` with `UserPlusIcon` and «Tomar chat».
- `ConversationAction`: a `DropdownMenuItem` with the same icon, the action label, and the secondary line.

### Header and menu integration

`MessageHead`:

- Add `TakeChatAction` before the bot toggle and the three-dot menu.
- Keep the existing header structure, avatar, contact name, selector, and actions.
- Do not introduce the prototype's separate attention sub-bar.

`ConversationAction`:

- Add a `DropdownMenuLabel` «Atención» at the top.
- Add the `TakeChatAction` menu item with the subtitle.
- Add a separator after the group.
- Keep the existing follow-up, unread, archive, block, and delete items in their current order.
- Do not add release, transfer, queue assignment, or postpone.
- Use `closeOnClick={!isOther}` so the menu stays mounted while the confirmation dialog is open, matching the `DeleteContactDialog` pattern. For direct takes, let the menu close.

### Selector label

Only translation values change. `UpdateConversationAssignee` already resolves the selected option label and uses `assignAdmin.assignedToMe` / `assignAdmin.assignedTo`:

- `assignAdmin.assignedToMe`: «Lo atiendes tú».
- `assignAdmin.assignedTo`: «Lo atiende {name}».

This covers users and teams. The existing trigger style remains; the prototype's bordered selector is not adopted in this ticket.

### Realtime takeover notice

`chat-store.ts`:

- Add `assignmentNotices: Record<string, string>` (conversation id → assignee user id).
- Add `applyConversationAssignment(props)`:
  - read the conversations before the update;
  - compute the notice map using `shouldRecordTakeoverNotice`;
  - preserve an existing notice when the same assignee repeats the event;
  - clear the notice when the conversation is unassigned, assigned to a team, or assigned to a different user;
  - call `updateConversations` with the new ids.
- `setAssignee` clears the notice for the active conversation after a local assignment or take.

`chat-realtime.tsx`:

- Handle `conversationAssigned` by calling `applyConversationAssignment` with the event data and the current user id, then `refreshConversationSummary`.
- No actor resolution is needed in the component; the store handles the decision.

`packages/business/src/conversation/service.ts`:

- Include `assignedBy: props.assignedBy ?? null` in the `conversationAssigned` broadcast.

`packages/partysocket-config/src/schemas.ts`:

- Add optional `assignedBy?: string | null` to `RealtimeEventConversationAssigned["data"]`.

### Server guard

Add `apps/builder/src/features/messages/utils/assignment-guard.ts`:

```ts
export const CONVERSATION_ASSIGNED_TO_ANOTHER_AGENT_MESSAGE =
  "Conversation is assigned to another agent"

export const assertAdvisorCanSend = (props: {
  assignedUserId: string | null
  currentUserId: string
}) => {
  if (props.assignedUserId && props.assignedUserId !== props.currentUserId) {
    throw new ChatbotXException(
      CONVERSATION_ASSIGNED_TO_ANOTHER_AGENT_MESSAGE,
      "conversationAssignedToAnotherAgent",
      403,
    )
  }
}
```

`create-message.action.ts`:

- After `findOrFail` and before the saved-reply branch, call `assertAdvisorCanSend` with the conversation and `ctx.user.id`.
- This guarantees the guard runs before uploads, message persistence, tracking updates, and queue enqueues.

`retry-message.action.ts`:

- Add `userId` to `RetryMessageProps`.
- Call `assertAdvisorCanSend` after the conversation is loaded and validated, before the inbox lookup and before delivery claim/queueing.
- Pass `ctx.user.id` from `retryMessageAction`.

The guard does not change `features/messages/api/private.ts`, `create-webchat-message.action.ts`, channel integrations, flows, or worker sends.

The UI maps `CONVERSATION_ASSIGNED_TO_ANOTHER_AGENT_MESSAGE` to a localized toast. Add the mapping to the `createMessageAction` error handler and the retry error handler. If the message does not match, show `serverError` as today.

### Internationalization

Add a `takeChat` namespace to all four builder locale files:

- `action`, `menuGroup`, `menuHint`, `menuHintMine`, `menuHintAvailable`
- `dialogTitle`, `dialogDescription`, `cancel`, `confirm`
- `successTitle`, `successDescription`, `successDescriptionNoPrevious`
- `blockedTitle`, `blockedBody`, `takenTitle`, `takenBody`
- `assignedToAnotherAgentError`, `advisorFallback`, `contactFallback`

Change the existing `assignAdmin` values:

- `assignedToMe`: «Lo atiendes tú».
- `assignedTo`: «Lo atiende {name}».

Spanish is the reference. English, pt-BR, and pt-PT must be natural translations. The builder `i18n:check` must pass.

## Files affected

| Area | File | Change |
| --- | --- | --- |
| Spec | `spec/feature/15947/spec.md` | Approval status updated; no behavior change. |
| Plan | `spec/feature/15947/plan.md` | This file. |
| Tasks | `spec/feature/15947/task.md` | Ordered checklist. |
| Helpers | `apps/builder/src/features/conversations/utils/assignment.ts` | New ownership and takeover helpers. |
| Helper tests | `apps/builder/src/features/conversations/utils/__tests__/assignment.test.ts` | New unit tests. |
| Guard | `apps/builder/src/features/messages/utils/assignment-guard.ts` | New send/retry guard and message constant. |
| Guard tests | `apps/builder/src/features/messages/utils/__tests__/assignment-guard.test.ts` | New unit tests. |
| Take UI | `apps/builder/src/features/conversations/components/take-chat-action.tsx` | New action, dialog, and trigger contract. |
| Composer gate | `apps/builder/src/features/messages/components/message-composer.tsx` | New ownership gate around `MessageInput`. |
| Blocked bar | `apps/builder/src/features/messages/components/assigned-agent-bar.tsx` | New presentational bar. |
| Bar tests | `apps/builder/src/features/messages/components/__tests__/assigned-agent-bar.test.tsx` | New render tests. |
| Composer tests | `apps/builder/src/features/messages/components/__tests__/message-composer.test.tsx` | New block/allow tests. |
| Layout | `apps/builder/src/features/chat/chat-layout.tsx` | Render `MessageComposer`; keep the same props. |
| Header | `apps/builder/src/features/messages/message-head.tsx` | Add the «Tomar chat» button. |
| Menu | `apps/builder/src/features/conversations/conversation-action.tsx` | Add the «Atención» group and item. |
| Store | `apps/builder/src/features/chat/store/chat-store.ts` | Add notices and `applyConversationAssignment`; clear on `setAssignee`. |
| Realtime | `apps/builder/src/features/chat/chat-realtime.tsx` | Call `applyConversationAssignment`; pass the current user id. |
| Business event | `packages/business/src/conversation/service.ts` | Add `assignedBy` to the `conversationAssigned` broadcast. |
| Event type | `packages/partysocket-config/src/schemas.ts` | Add optional `assignedBy` to the assignment event data. |
| Send guard | `apps/builder/src/features/messages/actions/create-message.action.ts` | Call `assertAdvisorCanSend` before side effects. |
| Retry guard | `apps/builder/src/features/messages/actions/retry-message.action.ts` | Pass `ctx.user.id`; call `assertAdvisorCanSend`. |
| Retry test | `apps/builder/__tests__/retry-message-action.test.ts` | Add `userId` to the `retryMessage` input and keep the existing conversation unassigned so the guard passes. |
| Translations | `apps/builder/messages/en.json` | Add `takeChat`; update `assignAdmin` labels. |
| Translations | `apps/builder/messages/es.json` | Add `takeChat`; update `assignAdmin` labels. |
| Translations | `apps/builder/messages/pt-BR.json` | Add `takeChat`; update `assignAdmin` labels. |
| Translations | `apps/builder/messages/pt-PT.json` | Add `takeChat`; update `assignAdmin` labels. |
| Layout test | `apps/builder/__tests__/chat-layout-panels.test.tsx` | Mock `message-composer` instead of `message-input`. |
| Docs | `docs/context/feature/conversation-assignment.md` | New feature context at closure. |
| Context | `spec/feature/15947/context.md` | Implementation outcome at closure. |

No database files are affected.

## Verification

### Automated

- `pnpm --filter builder check-types`
- `pnpm --filter builder lint` (runs the i18n key check)
- Targeted Vitest:
  - `src/features/conversations/utils/__tests__/assignment.test.ts`
  - `src/features/messages/utils/__tests__/assignment-guard.test.ts`
  - `src/features/messages/components/__tests__/assigned-agent-bar.test.tsx`
  - `src/features/messages/components/__tests__/message-composer.test.tsx`
  - `apps/builder/__tests__/chat-layout-panels.test.tsx`
- Root `pnpm lint` before closing the iteration, unless the environment cannot run it; record the reason in `context.md`.

### Test intent

- Ownership helper: mine, another user, team, unassigned.
- Take intent: disabled for mine, confirm for another user, take for team/unassigned.
- Takeover decision: previous owner is current user and new owner is another user; includes the `assignedBy` exclusion; ignores other transitions.
- Guard: throws for another user with code `conversationAssignedToAnotherAgent`; does not throw for self, team, or unassigned.
- Bar: generic and takeover titles/bodies render; the bar has no composer controls.
- Composer: another user renders the bar and not `MessageInput`; mine/team/unassigned render `MessageInput`; the takeover notice changes the copy.
- Layout: the existing panel test still passes with the composer wrapper.

### Manual QA

Use two workspace users in development. The full script is in [spec.md](spec.md#manual-qa). The minimum gate:

1. A owns the chat; B sees the blocked bar, cannot send, and sees both «Tomar chat» entry points.
2. B cancels the dialog; nothing changes.
3. B takes the chat; B's composer returns and B sees the success toast; A sees the takeover bar without reload.
4. A takes it back; B sees the takeover bar.
5. Reload both sessions; the owner sees the composer and the other advisor sees the generic bar with the correct name.
6. An unassigned chat and a team-assigned chat remain writable; «Tomar chat» takes them directly.
7. The customer receives no message, notice, or webhook from the ownership change.

No migration, persistent-data operation, service startup, production access, or real provider send is authorized by this plan.

## Risk assessment

| Risk | Level | Mitigation |
| --- | --- | --- |
| Changing a long-standing behavior where any member could reply to any conversation | Medium | The guard implements the ticket's explicit rule. Keep the guard in one helper so it can be reverted or scoped without touching the UI. Manual QA with two users. |
| False takeover notice when the current advisor reassigns through the selector | Medium | Add `assignedBy` to the realtime event (D7 revision) and require `assignedBy !== currentUserId` before recording the notice. |
| `MessageComposer` wrapper changes composer mount behavior or loses props | Medium | Pass all `MessageInput` props through unchanged; keep the same `key` in `ChatLayout`; update the layout test. |
| `useContactAssigneeOptions` requires `UserStoreProvider` | Low | The inbox already requires the provider for `MessageHead`; `MessageComposer` is inside the same tree. Tests mock the hook. |
| Team/unassigned wording or behavior needs product confirmation | Low | D1/D5/D6 are explicit; if QA finds different wording, change only the translation or the intent helper. |
| Realtime event consumers outside the builder | Low | The `assignedBy` field is optional and additive; older consumers ignore it. |
| Server rejection during a race is only partially localized | Low | Match the stable message constant and fall back to `serverError`; the UI blocks the normal path. |
| i18n key drift across four locales | Low | The builder i18n check fails on missing keys. |
| Contact-level assignment updates more than the open conversation | Low | This is existing behavior; documented in the spec and context. No new semantics. |

## Execution and approval gates

1. The user approves this plan and the D7 revision.
2. Create the implementation branch `feat/15947` only if the user approves it with the plan.
3. Implement in task order.
4. Run the automated checks and the manual QA.
5. Write `context.md` and `docs/context/feature/conversation-assignment.md`.
6. Do not commit, push, open a PR, run migrations, start services, or access production without a separate explicit approval.

## Open questions

None beyond the approved D1-D13 resolutions and the D7 revision. If the user prefers to keep D7 unchanged, the alternative is a client-side suppression flag for selector-initiated assignments, which is more state and less accurate for future transfers.
