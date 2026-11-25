# Specification: Take a chat handled by another agent

## Ticket

- URL: https://redmine.fibrazo.com.co/issues/15947
- Subject: ChatBotX: Agente - Menú del chat: lo atiende otro agente
- Tracker: Feature
- Priority: Normal
- Fixed version: 2026/11/24 - 2026/12/07
- Related tickets:
  - https://redmine.fibrazo.com.co/issues/15945 — transfer a chat to a specific advisor.
  - https://redmine.fibrazo.com.co/issues/15939 — attention menu, including release, transfer, queue assignment, and postpone.
- Design: [Figma «Chatbotx», section 5 · Menú del chat · Lo atiende otro agente](https://www.figma.com/design/YkSeUiRk5ZobmfgG90EP31/Chatbotx?node-id=260-3561)
- Goal: Let an advisor take a chat currently handled by another advisor, with a clear warning of what will happen, a confirmation step, and a notice to the previous advisor. The customer must not notice any change.
- Review date: 2026-11-24

## Approval status

Approved by the user ("si empeiza") on 2026-11-24. The user subsequently approved the implementation plan, including the D7 actor-field revision, and authorized all scoped local work, branch creation, checks, and the builder build ("si apruebo empeiza con todo haz el build y revisamos ok").

The user approved starting the specification and supplied a React prototype of the four visual states as orientation. The prototype is a visual and behavioral reference, not the production architecture; the implementation must follow the existing ChatbotX structure, components, data flow, and i18n rules.

## Problem

When a conversation is assigned to another advisor, the current inbox still lets any workspace member type and send in that conversation. The composer provides no indication that someone else is handling the chat, and there is no explicit action to take ownership. The previous advisor also receives no in-context notice when another advisor takes the conversation.

The ticket requires:

1. A blocked composer and an explanatory bar when another advisor handles the chat.
2. A «Tomar chat» entry point in the chat header and in the three-dot menu, inside «Atención».
3. A confirmation dialog before taking another advisor's chat.
4. Immediate ownership transfer and a success notice for the new advisor.
5. A notice for the previous advisor identifying who took the chat and explaining how to reply again.
6. No customer-visible change.

## Sources

- Ticket #15947 defines the functional requirements, acceptance criteria, and Spanish copy.
- Figma section 5 defines four states:
  - A-09: another advisor handles the chat; blocked composer bar; «Tomar chat» in the header and in the «Atención» menu.
  - A-10: confirmation dialog «¿Tomar el chat de X?» with «Ahora no» and «Sí, tomar chat».
  - A-11: the current advisor owns the chat; success toast; composer enabled.
  - A-12: the previous advisor sees «X tomó este chat» in the bottom bar.
- The user-supplied React prototype demonstrates the same four states with local `owner`, `confirmModalOpen`, and `showTakenToast` state. It confirms the visual hierarchy, copy, and interaction order. Its static conversation data, simulation chips, full page shell, hardcoded colors, and unassigned/team behavior are not production requirements.
- Existing code inspected:
  - `apps/builder/src/features/messages/message-head.tsx`
  - `apps/builder/src/features/messages/components/message-input.tsx`
  - `apps/builder/src/features/messages/actions/create-message.action.ts`
  - `apps/builder/src/features/messages/actions/retry-message.action.ts`
  - `apps/builder/src/features/conversations/conversation-action.tsx`
  - `apps/builder/src/features/conversations/actions/assign-conversation.action.ts`
  - `apps/builder/src/features/conversations/components/update-conversation-assignee.tsx`
  - `apps/builder/src/features/chat/chat-realtime.tsx`
  - `apps/builder/src/features/chat/store/chat-store.ts`
  - `apps/builder/src/features/users/provider/user-hook.ts`
  - `packages/business/src/conversation/service.ts`
  - `packages/partysocket-config/src/schemas.ts`

## Current implementation

The following findings are confirmed by source inspection. Runtime behavior has not been tested in this investigation.

| Area | Current behavior and evidence |
| --- | --- |
| Chat header | `MessageHead` renders the contact avatar and name, the assignment selector, an optional bot toggle, and `ConversationAction`. It has no «Tomar chat» button. |
| Assignment selector | `UpdateConversationAssignee` renders «Asignada a mí», «Asignada a {name}», or «Asignar conversación», and opens `AssignConversationDialog`. It does not distinguish another advisor from a team. |
| Three-dot menu | `ConversationAction` contains follow-up, mark unread, archive/unarchive, block/unblock, and delete contact. It has no «Atención» group and no assignment actions. |
| Composer | `MessageInput` never checks `assignedUserId`. It only replaces the composer for the WhatsApp/TikTok messaging window and the Messenger human-agent window. Any workspace member can type in a chat handled by another advisor. |
| Send action | `createMessageAction` loads the conversation by `id` and `workspaceId`, then persists the message and queues the channel send. It does not validate that the current user is the assignee. Saved replies go through the same action before the send branch. |
| Retry action | `retryMessage` validates the message, conversation, inbox, channel, delivery record, and messaging window, but not the assignee. `retryMessageAction` currently ignores `ctx.user`. |
| Assignment action | `assignConversationAction` accepts `contactIds` and `assignedId` (`u_<userId>`, `t_<teamId>`, or `null`). `assignConversation` resolves the member or team, loads **all** conversations for the contact, and calls `conversationService.updateAssignment`. |
| Assignment realtime | `updateAssignment` broadcasts `conversationUpdated` and `conversationAssigned`, then enqueues a notification to the new assignee when `assignedUserId !== assignedBy`. The existing notification is skipped when an advisor assigns the chat to themselves. |
| Realtime payload | `RealtimeEventConversationAssigned` carries `conversationIds`, `assignedUserId`, and `assignedInboxTeamId`. It does not carry the actor. |
| Realtime client | `chat-realtime.tsx` handles `conversationAssigned` by calling `updateConversations` with the two assignment ids and refreshing the conversation summary. It does not record who took the chat or whether the previous assignee was the current user. |
| Chat store | `setAssignee` updates `assignedUserId` / `assignedInboxTeamId` on the active conversation. It does not update `assignedUser` / `assignedInboxTeam` objects and has no takeover notice state. |
| Advisor names | `listConversationsItemResource` includes `assignedUser` and `assignedInboxTeam`. `useContactAssigneeOptions` exposes the workspace members and inbox teams as `u_<id>` / `t_<id>` options. `UserStoreProvider` auto-initializes the member and team lists on the inbox page. |
| Translations | `apps/builder/messages/{en,es,pt-BR,pt-PT}.json` contain the locale files. The selector labels live under `assignAdmin`; chat strings live under `actions` and `messages`. |
| Tests | `apps/builder/__tests__/chat-layout-panels.test.tsx` exercises the chat layout with mocked panels. There is no assignment-lock test. |

## Ownership model

The implementation must derive ownership from persisted conversation state, not from a local simulation state.

| Condition | State | Composer |
| --- | --- | --- |
| `assignedUserId === currentUserId` | Owned by the current advisor | Enabled |
| `assignedUserId` is another workspace member | Owned by another advisor | Blocked |
| `assignedUserId` is null and `assignedInboxTeamId` is null | Unassigned | Enabled |
| `assignedInboxTeamId` is set | Assigned to a team | Enabled |

Only the «owned by another advisor» state blocks the composer. Team assignment and unassigned conversations must remain usable. This preserves the existing queue workflow and the ticket's scope, which is about another advisor, not about team ownership.

«Tomar chat» is available in all states except when the current advisor already owns the chat. When another advisor owns the chat, it opens the confirmation dialog. When the chat is unassigned or assigned to a team, it takes the chat directly without a confirmation, because there is no other advisor to warn.

## Functional requirements

### R1: Blocked composer

- When another advisor owns the conversation, replace the entire composer area with a read-only notice.
- The notice must not render the text input, send button, attachment controls, emoji picker, quick-reply trigger, or media-library trigger.
- The message list, header, assignment selector, and three-dot menu remain usable.
- The notice occupies the composer area; it is not a tooltip, popover, or modal.
- The notice uses the destructive surface treatment from the shared design system, not a hardcoded color.
- Two copy variants:
  - Generic: the conversation was already owned by another advisor when opened.
  - Takeover: the conversation was owned by the current advisor and another advisor took it during the session.
- The generic variant tells the advisor who owns the chat and how to take it.
- The takeover variant tells the advisor who took the chat and that they must take it again to reply.

### R2: Header entry point

- Add a «Tomar chat» button to the chat header.
- The button is enabled when the chat is unassigned, assigned to a team, or owned by another advisor.
- The button is disabled when the current advisor owns the chat.
- The button uses the shared primary button style and an advisor/claim icon from the existing icon set.
- The button must remain usable at the existing header width; the contact name continues to truncate before the actions.

### R3: «Atención» menu entry point

- Add an «Atención» group label at the top of the three-dot menu.
- Add a «Tomar chat» item to that group with a secondary line:
  - «{advisor} lo atiende. Recibirá un aviso.» when another advisor owns the chat.
  - «Ya lo atiendes tú.» when the current advisor owns the chat.
  - No secondary line, or a neutral «Toma el chat para atenderlo.» when unassigned or assigned to a team.
- The item is disabled when the current advisor owns the chat.
- The item triggers the same behavior as the header button.
- Add a separator after the «Atención» group before the existing menu items.
- Do not add release, transfer, queue assignment, or postpone items in this ticket. Those belong to #15939 and #15945.

### R4: Confirmation dialog

- When another advisor owns the chat, both entry points open a confirmation dialog.
- The dialog must use the shared dialog/alert-dialog component and the existing focus, escape, and overlay behavior.
- Title: «¿Tomar el chat de {advisor}?».
- Description: «{advisor} está atendiendo el chat de {contact}. El chat pasará a ti y {advisor} recibirá un aviso. {contact} no verá ningún cambio.».
- Buttons: «Ahora no» and «Sí, tomar chat».
- «Ahora no» closes the dialog and changes nothing.
- «Sí, tomar chat» submits the take action, shows a pending state, and prevents duplicate submissions.
- On success, close the dialog and show the success notice.
- On failure, show the server error and leave the conversation state unchanged. A realtime assignment event may correct the local state afterward.
- The dialog copy must avoid gendered pronouns; use the advisor's name.
- The dialog is not shown for unassigned or team assignments.

### R5: Take action

- Reuse `assignConversationAction` with:
  - `contactIds: [conversation.contactId]`
  - `assignedId: u_<currentUserId>`
- The action already sets `assignedBy` from the authenticated user and emits the realtime assignment event.
- On success:
  - Update the local conversation assignment to the current advisor.
  - Clear any takeover notice for that conversation.
  - Refresh the conversation summary so the mine/unassigned counters stay correct.
  - Show a success toast with title «Ya atiendes este chat» and description «Le avisamos a {previousAdvisor}. Ya puedes responderle a {contact}.».
  - When there was no previous advisor (unassigned or team), omit the «Le avisamos» sentence and show «Ya puedes responderle a {contact}.».
- The action must not send a customer-facing message, call a channel API, or create a message row.
- The action must not unassign other advisors' conversations outside the existing contact-level assignment semantics. The existing action updates all conversations of the contact; this ticket reuses that behavior.

### R6: Previous-advisor notice

- When `conversationAssigned` arrives, compare the new `assignedUserId` with the conversation state before the update.
- If the previous `assignedUserId` was the current user and the new `assignedUserId` is another user, record a takeover notice for that conversation.
- The notice stores the new assignee id; the UI resolves the display name from the workspace member list, falling back to the `assignedUser` resource when available.
- The notice is per conversation and survives switching conversations during the same page session.
- The notice clears when:
  - the current advisor takes the conversation;
  - the conversation is assigned to the current advisor by any other path;
  - the stored notice no longer matches the current `assignedUserId`.
- After a page reload, the takeover notice is not required to survive; the generic blocked notice is acceptable because the persisted state only knows that another advisor owns the chat.
- The previous advisor does not receive a push notification from this ticket. The in-app realtime notice is the required «aviso».
- No change to the realtime event schema is required: the new `assignedUserId` identifies the advisor who took the chat in this flow. If a future ticket allows a third party to reassign the chat, the actor information can be added then.

### R7: Server-side enforcement

- `createMessageAction` must reject a send from a builder user when the conversation's `assignedUserId` exists and is not the current user.
- `retryMessageAction` must reject a retry under the same condition. Pass the authenticated user id into `retryMessage`.
- The rejection must happen before message persistence, attachment upload, queue enqueue, provider call, and tracking updates.
- Use a stable exception code (for example `conversationAssignedToAnotherAgent`) with HTTP status 403. The UI may map the code to a localized message; a race can still occur between rendering and submitting.
- The guard applies only to authenticated builder user actions. It must not change:
  - public/workspace-token API sends;
  - webchat guest sends;
  - bot/flow/worker sends;
  - channel integration sends.
- The guard applies regardless of channel. It is an assignment rule, not a provider rule.

### R8: Internationalization

- All new user-facing strings must use `useTranslations()`.
- Add keys to `en`, `es`, `pt-BR`, and `pt-PT`.
- Spanish is the reference copy; English, Brazilian Portuguese, and European Portuguese must be natural translations, not placeholders.
- Do not hardcode Spanish text in components.
- Reuse existing keys where the meaning matches; do not duplicate `assignAdmin` labels unnecessarily.

### R9: No persistence changes

- No database table, column, migration, seed, or backfill is required.
- The assignment state already exists on `Conversation`.
- The takeover notice is ephemeral client state.
- No new environment variable or feature flag is required.

## Copy (Spanish reference)

The implementation must use these meanings. Final strings may be adjusted for grammar and length, but not for intent.

```text
Selector, another advisor:     Lo atiende {advisor}
Selector, current advisor:     Lo atiendes tú
Selector, unassigned:         Asignar conversación
Selector, team:               Lo atiende {team}

Header button / menu item:    Tomar chat
Menu group:                   Atención
Menu hint, another advisor:   {advisor} lo atiende. Recibirá un aviso.
Menu hint, current advisor:   Ya lo atiendes tú.

Dialog title:                 ¿Tomar el chat de {advisor}?
Dialog description:           {advisor} está atendiendo el chat de {contact}. El chat pasará a ti y {advisor} recibirá un aviso. {contact} no verá ningún cambio.
Dialog cancel:                Ahora no
Dialog confirm:               Sí, tomar chat

Success toast title:          Ya atiendes este chat
Success toast description:    Le avisamos a {advisor}. Ya puedes responderle a {contact}.
Blocked bar, generic title:   {advisor} está atendiendo este chat
Blocked bar, generic body:    Para responder, primero toma el chat: pulsa «Tomar chat» o usa el menú de tres puntos.
Blocked bar, takeover title:  {advisor} tomó este chat
Blocked bar, takeover body:   Para volver a responder, toma el chat de nuevo.
```

## Acceptance criteria

### Ticket acceptance criteria

- [ ] AC-01: When another advisor owns the chat, the composer is blocked and the bottom bar indicates who owns it. *(Chat bloqueado)*
- [ ] AC-02: «Tomar chat» appears in the header button and in the «Atención» menu, with the text «… lo atiende. Recibirá un aviso.». *(Cómo tomarlo)*
- [ ] AC-03: Clicking it opens the confirmation dialog with «Ahora no» and «Sí, tomar chat». «Ahora no» changes nothing. *(Confirmación previa)*
- [ ] AC-04: With «Sí, tomar chat», the composer unblocks and «Ya atiendes este chat» appears. *(Chat tomado)*
- [ ] AC-05: The previous advisor sees «… tomó este chat» and that they must take the chat again to reply. *(Aviso al otro agente)*
- [ ] AC-06: The customer sees no notice or change. *(Cliente sin cambios)*

### Internal acceptance criteria

- [ ] AC-07: An unassigned conversation does not block the composer.
- [ ] AC-08: A conversation assigned to an inbox team does not block the composer.
- [ ] AC-09: When the current advisor owns the chat, the header button and menu item are disabled and the selector says «Lo atiendes tú».
- [ ] AC-10: Taking a chat uses the existing assignment action and does not create a message or call a channel API.
- [ ] AC-11: A direct `createMessageAction` call from another advisor is rejected before message persistence and queueing.
- [ ] AC-12: A direct `retryMessageAction` call from another advisor is rejected before delivery claim and queueing.
- [ ] AC-13: Public API, workspace-token, webchat, bot, flow, and worker sends still work as before.
- [ ] AC-14: The previous-advisor takeover notice appears live without a reload; a reload falls back to the generic blocked notice.
- [ ] AC-15: All four locale files contain the new keys, and the builder i18n check passes.
- [ ] AC-16: No database migration, new dependency, or production environment change is required.

## Open decisions

The defaults below were approved with the specification. The approved plan supersedes D7 with an optional `assignedBy` event field to distinguish a takeover from a self-initiated reassignment.

### D1: Blocking scope for team and unassigned conversations

Proposed: do not block. Only another **user** assignment blocks. Team-assigned and unassigned chats remain writable, preserving the queue workflow and matching the ticket's «otro agente» scope.

### D2: Server-side enforcement

Proposed: enforce the rule in `createMessageAction` and `retryMessageAction` for builder users. Without it, the block is cosmetic and can be bypassed by a stale client or a direct action call. API, webchat, bot, and worker sends remain unchanged.

### D3: Takeover notice persistence

Proposed: keep the takeover notice in the client session only. After reload, show the generic blocked bar. Persisting a «took» event would require new storage and is outside the ticket.

### D4: Take action scope

Proposed: reuse `assignConversationAction`, which assigns all conversations of the contact. This matches the existing assignment selector and avoids a split ownership state. A per-conversation assignment action is not proposed.

### D5: Confirmation for unassigned or team chats

Proposed: no confirmation dialog. The dialog exists to warn about displacing another advisor; there is no other advisor in these states.

### D6: Selector wording for teams

Proposed: use «Lo atiende {team}» for team assignment. If the team label reads poorly, keep «Asignada a {team}» for teams and use «Lo atiende {advisor}» only for users.

### D7: Realtime payload change

Proposed: no change. `conversationAssigned.assignedUserId` identifies the new owner in this flow. The client detects the transition from its previous store state. Adding an `assignedBy` field is deferred to the transfer ticket if a third-party actor must be distinguished.

### D8: Retry behavior

Proposed: apply the same assignment guard to retry. A retry is a reply and must not bypass the ownership rule.

### D9: Order of composer blockers

Proposed: evaluate the assignment block before the messaging-window block. Taking the chat does not reopen a closed WhatsApp window, so after taking, the window notice may still replace the composer.

### D10: «Tomar chat» visibility

Proposed: always visible in the header and menu; disabled when the current advisor owns the chat. This matches A-11 and avoids a layout jump between states.

### D11: Copy source

Proposed: use the ticket/Figma copy with neutral pronouns. Do not copy the prototype's redundant line «{contact} ahora lo atiende {advisor}» in A-12; the ticket's title plus «Para volver a responder, toma el chat de nuevo.» is sufficient.

### D12: Server rejection UX in a race

Proposed: show a localized error toast and refresh the conversation state. The realtime assignment event should correct the owner. Do not open a blocking modal for a race.

### D13: Notification to the previous advisor

Proposed: in-app realtime notice only. A push notification or persistent notification row is not required by the ticket and would expand the scope.

## Scope limits

- Do not implement release, transfer to an advisor, queue assignment, or postpone. Those are #15939 and #15945.
- Do not implement the «Retomar la conversación tras 24 horas» template flow. That is #15954.
- Do not change message delivery/read states. That is #15953.
- Do not change channel integrations or provider behavior.
- Do not change the guest webchat send path.
- Do not redesign the inbox shell, the conversation list, the contact panel, or the message list.
- Do not add static demo data, simulation controls, or hardcoded colors from the prototype.
- Do not add a database migration, new dependency, environment variable, or feature flag.
- Do not add new workspace permission keys. The existing workspace action authorization applies.

## Verification requirements

### Automated checks

- Unit tests for the pure ownership helper:
  - current user assignment;
  - another user assignment;
  - unassigned;
  - team assignment.
- Unit tests for the takeover-notice decision:
  - previous owner was the current user and the new owner is another user;
  - previous owner was another user;
  - previous owner was null or a team;
  - new owner is the current user;
  - new owner is null or a team.
- Component test for the blocked composer:
  - another advisor renders the bar and no composer controls;
  - the current advisor renders the composer;
  - unassigned and team render the composer;
  - takeover vs. generic copy.
- Component test for the menu/header entry points if the test harness can render them without duplicating the dialog; otherwise cover the pure state helper and the dialog copy.
- `pnpm --filter builder check-types`
- `pnpm --filter builder lint` (i18n check)
- Targeted `pnpm --filter builder test -- <files>` for the new tests.
- Root `pnpm lint` before closing the iteration, unless the environment cannot run it; record the reason.

### Manual QA

Use two workspace users in development. A third user is not required.

1. User A owns the chat. User B opens it.
   - B sees the blocked bar with A's name.
   - B sees «Tomar chat» enabled in the header and menu.
   - B cannot type, attach, or send.
2. B clicks «Tomar chat» from the header and cancels.
   - Nothing changes for A or B.
3. B clicks «Tomar chat» from the menu and confirms.
   - B owns the chat, the composer appears, and the success toast names A.
   - A sees the takeover bar with B's name without a reload.
   - A's composer is blocked.
4. A clicks «Tomar chat» and confirms.
   - A owns the chat again.
   - B sees the takeover bar.
5. Reload both sessions.
   - The owner sees the composer.
   - The other advisor sees the generic blocked bar and the correct owner name.
6. Use an unassigned conversation.
   - The composer is enabled.
   - «Tomar chat» takes the chat directly without a confirmation.
7. Use a team-assigned conversation.
   - The composer is enabled.
   - «Tomar chat» takes the chat directly.
8. Confirm the customer receives no new message, notice, or webhook because of the ownership change.
9. Confirm the selector label changes between «Lo atiende …» and «Lo atiendes tú».
10. Confirm the conversation summary counters update after taking a chat.

No migration, persistent-data operation, service startup, production access, or real provider send is authorized by this specification.

## Skills and rules

Load these skills before implementation:

- `builder-ui-i18n` — builder UI components, shared UI usage, and translations.
- `security-review` — server-side authorization and workspace scoping for the send/retry guard.
- `testing-workflow` — test placement and the verification gate.
- `human-writing` — SDD prose without AI tells.

Rules:

- `.agents/rules/data-access.md`: do not add direct `db` imports in the app layer. The existing `createMessageAction` has legacy direct imports; do not expand them. Use the business service for any new data access.
- `.agents/rules/no-dynamic-import.md`: no dynamic imports in packages, integrations, worker, CLI, MCP server, or JavaScript executor. The builder allows them, but this change does not need them.
- `.agents/rules/git.md`: do not stage, commit, push, branch, or open a PR without explicit user approval. The spec authorizes no Git operation.
- Invariant #4: when using `useHookFormAction` / `useAction` with `bindArgsSchemas`, bind the workspace id with `.bind(null, workspaceId)`.
- Invariant #7: every user-facing string uses `useTranslations()`.
- Invariant #9: no new direct `db` usage in `apps/` or `integrations/`.
- Invariant #3 is not triggered; no `ChannelType` value changes.
- Invariant #2 is not triggered; no database relations change.

## Settings and flags

None. No environment variable, feature flag, queue, cron, or migration is added.

## Documentation to update at implementation closure

- Create `docs/context/feature/conversation-assignment.md` with:
  - the ownership model (self / other user / team / unassigned);
  - the composer block rule;
  - the take action and its contact-level semantics;
  - the realtime takeover notice;
  - the server guard and its API/bot exceptions;
  - the verification commands and manual QA outcome.
- Update `docs/context/feature/conversation-inbox-filters.md` only if the new selector wording or assignment behavior changes a documented filter behavior.
- Update `spec/feature/15947/context.md` with the implementation outcome, files changed, tests run, and deviations.

## Next approval gate

1. The user approves this specification.
2. Write `plan.md` and `task.md` with the file-level changes, decisions D1-D13, verification, and risk.
3. The user approves the plan.
4. Implement within the approved scope.
