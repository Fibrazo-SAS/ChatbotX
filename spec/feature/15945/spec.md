# Specification: Transfer a chat to a specific advisor

## Ticket and status

- Ticket: https://redmine.fibrazo.com.co/issues/15945
- Tracker: Feature
- Priority: Normal
- Related work: #15939 (attention menu) and #15947 (taking another advisor's chat).
- Design: https://www.figma.com/design/YkSeUiRk5ZobmfgG90EP31/Chatbotx?node-id=490-27989
- Implementation approved by the user: "esta perfecto empiza con la implementacion".
- This specification is in English. The Spanish explanation is delivered in the conversation; no `spec.es.md` file is created.

The Redmine requirements were read. Its image downloads require authentication, and the Figma screenshot request reached the account's tool limit. The supplied React prototype describes taking another advisor's chat and supplies layout context; it does not contain the transfer dialog. Exact visual matching of that dialog remains unverified.

## Problem and goal

An advisor needs to pass the chat they are handling to a specific colleague. The recipient must see the assignment and receive a notice. The sender must stop being able to reply accidentally and must explicitly take the chat again before replying.

The existing assignment flow already changes ownership, broadcasts assignment events, and enqueues a push notification for another assigned user. The builder also has ownership-based composer and server send guards from #15947. This feature extends those paths.

## Acceptance criteria

- [ ] CA-01: The attention menu offers "Transferir a un asesor" for a chat handled by the current user. It opens "Transferir chat" with the text "Lo atiendes tú. El asesor recibirá un aviso." Each eligible advisor has initials, a name, and an assigned-chat count.
- [ ] CA-02: "Buscar agente" filters by name. Only one advisor can be selected. The confirmation button displays "Transferir a {advisor}" and is disabled without a valid selection or while submitting.
- [ ] CA-03: A successful transfer changes the responsible advisor, removes the conversation from the sender's matching personal inbox, and makes it available in the recipient's matching inbox. The recipient receives an in-app assignment notice while connected; the existing push channel is used when configured and the recipient has a valid device token.
- [ ] CA-04: The sender sees "Chat transferido a {advisor}" and "Ya no está en tu bandeja." The ticket also requests "Recibió un aviso."; that delivery claim requires the resolution described under D6.
- [ ] CA-05: The open detail shows "Lo atiende {advisor}", keeps "Tomar chat" enabled, and replaces the composer with "Transferiste este chat a {advisor}" and "Para volver a responder, toma el chat de nuevo." Writing, sending, attachments, saved-reply sends, and retries remain blocked for the former owner.
- [ ] CA-06: Taking the chat through the header button or the attention menu restores ownership to the current advisor and removes the assignment block. Both entry points use the same behavior. Taking does not bypass other restrictions, such as an expired provider messaging window.

The sender's confirmation and blocked detail must remain visible after the row leaves the personal inbox. The conversation is not deleted or hidden from users who are otherwise authorized to view it in an all-conversations view.

## Proposed behavior decisions

These decisions were approved with the implementation plan.

### D1: Transfer eligibility

Only the current responsible advisor can initiate this transfer. The server derives the actor from the authenticated session and validates ownership again when applying the change.

The recipient is a different, enabled advisor in the same workspace. Team assignment, unassignment, and self-transfer are excluded from this dialog. Existing workspace permissions remain in force.

### D2: Advisor counts

The count is the number of non-archived conversations directly assigned to that advisor in the authorized workspace. It is independent of the sender's current search, cursor page, and personal-inbox filter. Advisors with no matching conversations display zero.

Use server aggregates; do not count loaded browser rows or issue one count query per advisor.

### D3: Conversation scope

The proposal transfers only the selected conversation, identified by `conversationId` and `workspaceId`. Another DM or comment thread for the same contact is unchanged.

Current individual "Tomar chat" controls call the contact-wide assignment action. Header/menu taking must become conversation-scoped too, so retaking the transferred chat does not overwrite a colleague's other conversations for the same contact. This explicitly changes the individual take scope documented for #15947. Generic contact assignment, bulk assignment, and public APIs keep their existing scope.

D3 is approved with the implementation plan.

### D4: Concurrency and failures

The server must condition the ownership update on the expected current assignment. If another operation wins first, return a conflict and refresh the displayed assignment. An unsuccessful transfer must not show success or change local ownership.

A duplicate submission must not produce two successful transfers or duplicate assignment side effects. A successful ownership change is not undone because a later notification transport fails.

### D5: Blocking and recovery

The assignment block is based on persisted ownership, with server checks for authenticated builder sends and retries. Local toast state must never be the authority for permission to send.

The transfer-specific explanation is session-local. After a reload or a missed event, show the existing generic ownership block if transfer context is unavailable. The composer remains blocked while another advisor owns the conversation.

In the transferred state, the generic assignee selector must not offer an alternative self-assignment or unassignment path that bypasses "Tomar chat". This does not introduce a new workspace permission or redesign administrative bulk assignment.

### D6: Notification delivery and copy

The existing realtime and notification queues are best effort. Push can be unavailable because Expo is unconfigured or the advisor has no registered device. Queue acceptance does not prove that a person received an alert.

The proposal adds a recipient-facing in-app notice through the assignment event and reuses eligible push notifications. It does not add persistent notification storage or a delivery-receipt system.

The sender's success title confirms the ownership change. Use "Recibió un aviso." only when the product has evidence supporting that statement. The approved fallback is "El chat ya está asignado a {advisor}. Ya no está en tu bandeja." An enqueue result must not be presented as a delivery receipt.

### D7: Inbox and detail state

Respect each user's filters when updating inbox membership. A transfer does not remove the conversation from an unrestricted all-conversations view.

Keep the open detail available independently of the filtered list so the sender can read the blocked state and take the chat again. Do not use that retained detail to bypass server visibility restrictions.

### D8: Presentation and languages

Reuse the existing builder layout, shared dialog controls, avatar fallback, and attention menu. Do not port the prototype's mock data, page shell, demo-state switcher, or unrelated sidebar content.

All UI copy uses translation keys. Spanish is the reference copy; update `en`, `es`, `pt-BR`, and `pt-PT` together. Reuse existing common and assignment keys where they fit.

## Non-goals

- Implementing the other attention-menu operations owned by #15939.
- Creating new channels, workspace permission keys, dependencies, or database tables.
- Changing bot, flow, guest webchat, public API, or provider-worker send permissions.
- Cancelling messages that already passed validation or reached a provider queue before transfer.
- Guaranteeing notification delivery to an offline advisor without an existing transport.
- Building persistent transfer history or notification acknowledgments.
- Applying migrations, starting services, sending real provider messages, accessing production, or performing Git publication operations.

## Skills and rules

For implementation, load `builder-ui-i18n`, `business-data-access`, `reliability-concurrency`, `security-review`, `testing-workflow`, and `human-writing`. Use `modern-web-guidance` for the dialog and client interaction work, and `turborepo-workflow` for workspace verification.

Load `drizzle-database` if aggregate or conditional-update queries are added. Load `worker-development` if the notification worker must change. Read the relevant installed Next.js guides before writing builder code.

Follow `.agents/rules/data-access.md`, `.agents/rules/no-dynamic-import.md`, and `.agents/rules/human-writing.md`.

Do:

- Scope reads and mutations by the authorized workspace.
- Route app data access through business services or repositories.
- Derive actor identity from authentication.
- Preserve existing ownership and provider-window checks.
- Emit assignment side effects only for a successful state change.

Do not:

- Add direct database access to app or integration code.
- Use loaded inbox rows as workload totals.
- Treat a failed request as a successful local reassignment.
- Claim delivery of a notification from queue acceptance alone.
- Expand the generic or bulk assignment behavior silently.

## Settings and flags

No new flag, environment variable, dependency, or migration is proposed. Existing realtime and push configuration remains in use. Missing push configuration must not prevent a valid transfer.

## Verification

Automated coverage must include CA-01 through CA-06, unauthorized/cross-workspace recipients, stale ownership, duplicate submissions/events, workload counts, same-contact sibling conversations, filtered-list membership, retained detail, and existing take/send guards.

Manual QA uses two advisors in the same authorized test workspace. Confirm transfer, recipient notice, sender removal from "Mías", retained blocked detail, both take entry points, and unchanged sibling conversations. Service startup, persistent data changes, and real provider sends require their own authorization.

## Documentation to update at implementation close

- `docs/context/feature/conversation-assignment.md`
- `docs/context/feature/conversation-inbox-filters.md` if inbox reconciliation behavior changes.
- `spec/feature/15945/task.md` after plan approval.
- `spec/feature/15945/context.md` with actual changes, checks, deviations, and remaining manual QA.
