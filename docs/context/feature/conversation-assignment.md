# Conversation assignment and taking a chat

## Ownership

The advisor inbox reads the owner from `Conversation.assignedUserId` and `assignedInboxTeamId`.

| Assignment | Composer | Take chat |
| --- | --- | --- |
| Current advisor | Enabled | Disabled |
| Another advisor | Replaced by a blocked notice | Requires confirmation |
| Inbox team | Enabled | Takes directly |
| Unassigned | Enabled | Takes directly |

The rule is shared across channels. Taking a chat does not reopen an expired provider messaging window.

## Taking a chat

`TakeChatAction` provides the header button and the item in the three-dot menu's attention group. Both use the same confirmation and action logic.

The component calls `takeConversationAction` with the conversation ID and the user/team assignment the advisor reviewed. The server derives the actor from the authenticated user and validates enabled workspace membership and inbox access.

Individual header/menu taking is conversation-scoped after #15945. Generic contact assignment through `assignConversationAction`, bulk operations, and public APIs retain their existing contact-wide scope. Taking or transferring does not create a customer message.

After success, the component updates the source conversation, clears its takeover notice, refreshes the summary counters, and shows a success toast. A delayed action targets the original conversation id even if the advisor has switched chats.

## Previous-advisor notice

`conversationAssigned` contains the new user/team ids and an optional `assignedBy`. The business service populates the actor when supplied by the assignment caller.

The chat store records a takeover notice when the previous owner is the current advisor and another advisor takes the chat themselves. A self-initiated reassignment, third-party reassignment, or event without an actor updates the ownership but does not claim that the new owner took it.

The notice is kept per conversation during the page session. Duplicate events preserve it; a different owner, local reassignment, reset, or deletion clears it. After reload, another advisor's conversation shows the generic blocked notice.

Realtime publication uses the existing best-effort broadcast queue. The success toast confirms the ownership change, not delivery of the notice: «{advisor} ya no atiende este chat. Ya puedes responderle a {contact}.». A disconnected advisor needs reconnect/reload to recover the current assignment.

Advisor names come from the workspace member options or the matching assigned-user resource. A stale resource belonging to a different user is never used as the current owner's name.

## Composer and server checks

`MessageComposer` replaces `MessageInput` with `AssignedAgentBar` when another user owns the chat. No send, upload, emoji, or quick-reply controls are rendered in the blocked area. Saved replies remain manageable elsewhere, but cannot bypass the send guard. The message list also disables retries while another advisor owns the conversation.

`assertAdvisorCanSend` protects the authenticated builder entry points:

- `createMessageAction`: after the workspace-scoped conversation lookup, before saved replies, uploads, persistence, and queueing.
- Private replies from that action also validate the resolved DM destination before attachments and message writes.
- `retryMessageAction`: after validating the message/conversation relationship, before claiming a delivery attempt or queueing a retry. The action binds the workspace id and supplies `ctx.user.id`.

Rejections use `conversationAssignedToAnotherAgent` with HTTP status 403. The builder displays a translated error and reloads the source conversation's assignment.

The guard does not change public/workspace-token API sends, guest webchat, bot/flow jobs, or channel workers. It checks ownership at request validation; it is not a lock spanning assignment changes and provider dispatch.

## Transferring a chat

`TransferChatAction` adds "Transferir a un asesor" to the attention group. It is enabled only for the current responsible advisor. The dialog fetches other enabled workspace members with inbox access, supports one selected recipient and a case-insensitive name search, and displays initials and server-calculated workload counts.

`conversationService.listTransferAdvisors` counts non-archived conversations directly assigned to each eligible member in the workspace. It does not use the browser's loaded page, active filters, or one query per advisor. Missing groups display zero; a request failure remains an error.

`transferConversationAction` calls `conversationService.transferToAdvisor`. The shared `advisor-assignment.ts` business module validates membership and applies a transaction-owned conditional update, scoped by workspace, conversation, and the expected user/team assignment. A stale assignment returns `assignmentChanged` with status 409. `takeForAdvisor` uses the same transition mechanism. Same-contact sibling conversations are unchanged.

The transaction commits before cache invalidation, realtime events, domain/analytics events, and notification enqueueing. Post-commit transport failures are logged independently and do not turn an already-committed transfer into a rejected action. Generic assignment keeps its existing mutation entry point.

Scoped events add optional `assignmentKind` and `eventId` fields. Older producers and clients remain compatible. Push job IDs include the scoped transition ID so a later legitimate transfer back to the same advisor is not suppressed by a retained earlier job. Taking never sends a push to oneself.

The recipient gets an in-app toast for a transfer event even if the conversation is absent from the loaded list. The realtime adapter keeps a bounded event-ID deduplication set; a new transfer ID produces a new notice. Push still depends on existing Expo configuration and registered devices. Neither channel is a delivery-receipt system.

The sender sees "Chat transferido a {advisor}" with the approved fallback "El chat ya está asignado a {advisor}. Ya no está en tu bandeja." This confirms assignment without claiming notification receipt.

## Release, queue assignment, and postpone

The attention menu also exposes «Liberar chat», «Asignar usuario a cola de atención», and «Posponer atención» (#15939). Release and queue assignment use the same conditional transition path as take and transfer:

- The caller must be the current assignee.
- The update matches the expected user/team assignment and returns `assignmentChanged` (409) on a race.
- The scope is one conversation, not the whole contact.
- Release clears both assignment fields; queue assignment validates the workspace inbox team and sets `assignedInboxTeamId`.
- Both transitions clear `Conversation.postponedUntil`.

Postpone sets `Conversation.postponedUntil` to the selected 1, 4, 8, or 12-hour deadline. The chat stays assigned to the same advisor but is hidden from the list, membership endpoint, and summary counts while the value is in the future. A per-minute cron clears due values and broadcasts `conversationUpdated` with `postponedUntil: null`; the list query also treats due values as active, so a missed event or reload cannot leave the chat hidden.

The detailed behavior, realtime contract, and verification record are in `docs/context/feature/conversation-postpone.md`.

## Filtered membership and retained detail

`POST /workspaces/{workspaceId}/conversations/membership` is session-authenticated and checks at most 100 IDs against the same server-side filter builder as the conversation list. It ignores cursor pagination for those IDs. Workspace-token APIs are unchanged.

The store reconciles only the requested rows: remove non-matches, replace matches, and prepend matching missing recipient rows without changing selection or the existing cursor. Assignment-scoped inboxes also check membership on reconnect and before inserting a missing row for a new message. A filter/reset epoch rejects responses from a previous view. Per-conversation mutation versions refetch changed targets without dropping unrelated chats or overwriting newer messages/read state. Reset also invalidates in-flight page requests.

`activeConversationDetail` holds one authorized open snapshot separately from filtered list membership. `selectActiveConversation` and `selectConversationById` serve detail consumers, including header, composer, message retries/actions, saved replies, contact panels, notes, and flow selection. A transferred row can leave "Mías" while its blocked detail remains open. Confirmed forbidden/not-found detail refreshes remove it; transient transport errors retain it.

Session-local `transferNotices` select "Transferiste este chat a {advisor}" and "Para volver a responder, toma el chat de nuevo." Retaking clears the transfer notice and restores the assignment state. After a reload without transfer context, the generic other-advisor block applies.

The per-chat assignee selector is read-only while another advisor owns the conversation, so self-assignment or unassignment there cannot bypass "Tomar chat". Generic administrative/bulk assignment is unchanged. Taking does not reopen an expired provider messaging window.

## Files

- Ownership helpers: `apps/builder/src/features/conversations/utils/assignment.ts`
- Take action UI: `apps/builder/src/features/conversations/components/take-chat-action.tsx`
- Composer gate: `apps/builder/src/features/messages/components/message-composer.tsx`
- Blocked bar: `apps/builder/src/features/messages/components/assigned-agent-bar.tsx`
- Server guard: `apps/builder/src/features/messages/utils/assignment-guard.ts`
- Client-safe error identifier: `apps/builder/src/features/messages/utils/assignment-error.ts`
- Assignment state: `apps/builder/src/features/chat/store/chat-store.ts`
- Detail selectors: `apps/builder/src/features/chat/store/chat-store-selectors.ts`
- Transfer UI: `apps/builder/src/features/conversations/components/transfer-chat-action.tsx`
- Conditional transitions and counts: `packages/business/src/conversation/advisor-assignment.ts`
- Realtime adapter: `apps/builder/src/features/chat/chat-realtime.tsx`
- Server event: `packages/business/src/conversation/service.ts`
- Event contract: `packages/partysocket-config/src/schemas.ts`

## Verification

The original take-chat implementation record is in `spec/feature/15947/context.md`. Transfer changes, verification results, and remaining two-user QA are in `spec/feature/15945/context.md`.

No migration, dependency, feature flag, or new permission is required.
