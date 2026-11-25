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

The component calls the existing `assignConversationAction` with the contact id and `u_<currentUserId>`. The server derives the actor from the authenticated user and validates the assignee's workspace membership.

Assignment remains contact-wide: all conversations of the contact are assigned, not just the open conversation. No message is created or sent to the customer.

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

## Files

- Ownership helpers: `apps/builder/src/features/conversations/utils/assignment.ts`
- Take action UI: `apps/builder/src/features/conversations/components/take-chat-action.tsx`
- Composer gate: `apps/builder/src/features/messages/components/message-composer.tsx`
- Blocked bar: `apps/builder/src/features/messages/components/assigned-agent-bar.tsx`
- Server guard: `apps/builder/src/features/messages/utils/assignment-guard.ts`
- Client-safe error identifier: `apps/builder/src/features/messages/utils/assignment-error.ts`
- Assignment state: `apps/builder/src/features/chat/store/chat-store.ts`
- Realtime adapter: `apps/builder/src/features/chat/chat-realtime.tsx`
- Server event: `packages/business/src/conversation/service.ts`
- Event contract: `packages/partysocket-config/src/schemas.ts`

## Verification

The implementation record and exact check results are in `spec/feature/15947/context.md`. The two-user manual QA script is in `spec/feature/15947/spec.md`.

No migration, dependency, feature flag, or new permission is required.
