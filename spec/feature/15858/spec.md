# Specification: Quick Replies Editor and Chat Shortcut

## Ticket
- **URL**: https://redmine.fibrazo.com.co/issues/15858
- **Tracker**: Feature
- **Priority**: High
- **Goal**: Complete the existing quick-replies feature with the editor, workspace/personal scopes, duplicate-shortcut validation, slash-menu interaction, and WhatsApp image-caption behavior described in the ticket and supplied JSX mockup.

## Problem

The builder already has a saved-replies manager, a rich-text editor, a slash-triggered chat popover, and a send action. The current implementation does not fully match the ticket: it has no reply name or scope fields, loses rich-text formatting when saving, applies the 4096-character limit to both text fields, does not enforce unique shortcuts, filters slash results by substring/message text, sends a selected reply immediately rather than inserting it into the composer, and sends the image and final text as separate parts instead of an image with a caption. The manager and chat popover also lack several elements shown in the supplied design reference.

The JSX mockup supplied by the requester is the visual reference for the two Redmine screenshots. The written Redmine criteria remain authoritative where the mockup differs (for example, slash filtering must use shortcut prefixes, and only the specified keyboard behavior is required).

### Feedback on Telegram image replies

The ticket's November 18 feedback shows a reply configured as initial text, image, and final text. In the chat history, the final text appears above the image. The reported send error is `Bad Request: failed to get HTTP URL content`.

`apps/builder/src/features/messages/components/message-item.tsx` renders message text before attachments. `integrations/telegram/src/handlers/message/outgoing-message/index.ts` sends the text before the photo instead of using the photo caption. `apps/builder/src/features/messages/actions/create-message.action.ts` passes a public storage URL to the channel job, while `apps/builder/src/features/messages/queries/index.ts` generates signed URLs for the history view. The effective URL and the response Telegram received have not been verified; the storage configuration or network cause remains unknown.

## Acceptance Criteria

### Manager and scope
- [ ] The manager lists each reply's shortcut, name, message excerpt, scope, and actions.
- [ ] The manager supports search by name, shortcut, or message and scope filters for all replies, the current user's replies, and team replies, with counts consistent with the filtered and total result sets.
- [ ] The inline editor presents Name, Shortcut, Scope, and Message in that order.
- [ ] New replies can be assigned to **Mías** (creator's personal collection) or **Equipo** (shared workspace collection). The manager's “Todas” view combines the two collections without changing either scope.
- [ ] A reply scoped to **Equipo** is linked to one specific inbox team (bandeja de entrada team) chosen in the editor. Only members of that inbox team see and use it; workspace superadmins see every team reply. In editions without inbox teams, or workspaces that have none, the **Equipo** scope is disabled and only **Mías** is offered.
- [ ] Team replies saved before the inbox-team link are reset to the legacy state (visible in Todas only) by migration; no team is guessed for them.
- [ ] Preserve existing team-reply editing behavior; role-based editing permissions remain follow-up work. Personal replies must not be exposed to other users through the list, direct send action, or other read paths.
- [ ] Only the creator may delete a reply by default. A member with the explicit `manageSavedReplies` permission — `superAdmin` implies it — may also delete shared (`team`) and legacy replies created by others; personal replies of other users stay invisible and undeletable. Hide deletion in the UI when neither condition holds and re-check both server-side.
- [ ] Existing saved replies remain accessible as they are today. Do not silently reclassify every legacy row as personal or team; determine a backward-compatible legacy treatment before applying any migration.

### Editor
- [ ] A message is required; saving without one is prevented.
- [ ] The toolbar has exactly these 12 controls, in the ticket's order: undo, redo, bold, italic, strikethrough, monospaced, bulleted list, numbered list, quote, link, image, emoji. Each formatting control applies to the selected text. There is no variable-picker control.
- [ ] Rich-text formatting selected in the editor survives saving and editing; the send path must render supported formatting without sending raw HTML to contacts.
- [ ] The initial text is limited to 4096 characters and displays an `n / 4096` counter. The text below an image is limited to 1024 characters and displays an `n / 1024` counter. Exceeding either limit prevents saving and displays an error.
- [ ] An image can be inserted below the initial text, and the user can enter final text below the image. Replacing an image is done by removing it and inserting another.
- [ ] Only JPEG and PNG images up to 5 MB are accepted. Invalid or oversized images are rejected, are not attached, and produce an error.
- [ ] The message box can be resized by dragging its lower-right handle.
- [ ] A shortcut is optional. When present, it is displayed with one leading slash and no space (for example, `/recarga`).
- [ ] Shortcuts are unique within a workspace, ignoring case and an optional leading slash, across both personal and team scopes. On conflict, the input is styled as invalid, the error names the conflicting reply, Save is disabled, and the helper text says “Corrige el atajo para guardar”. A unique shortcut can be saved.
- [ ] Cancel and Save remain available below the editor, with Save disabled while the form is invalid or submitting.

### Slash menu in chat
- [ ] Typing `/` in the chat composer opens the menu above the composer and lists all replies, including replies without shortcuts.
- [ ] Characters after `/` filter only shortcuts that start with the entered text (case-insensitive). Returning to `/` shows all replies; deleting `/` closes the menu.
- [ ] The first result is highlighted. Arrow keys change the highlighted result, Enter inserts the selected reply into the composer, and Esc closes the menu. Selecting a reply does not send it automatically.
- [ ] Each result shows the reply name, message beginning, and shortcut. The menu shows the filtered count out of the total count and the navigation/insert/close hints.
- [ ] The menu footer has an “Administrar respuestas” action that opens the “Respuestas rápidas” tab.
- [ ] The slash menu does not open a separate reply-preview view.

### Sending
- [ ] A reply without an image is inserted into the composer and sent only after the agent submits it.
- [ ] A reply with an image must also be staged for review after selection; the send path must not discard its image or final text.
- [ ] For WhatsApp, a reply with an image is sent as exactly two messages: the initial text, followed by the image with the final text as its caption.
- [ ] If WhatsApp's 24-hour messaging window is closed, no part of the reply is sent and the user is notified.

### Telegram feedback acceptance criteria
- [ ] A saved reply's image and final text appear in that order in the chat history. Existing rendering for other messages remains unchanged.
- [ ] Telegram receives the final text as the image caption, without a separate message for that text.
- [ ] Investigate the failed image URL using the effective environment configuration and an anonymous external request to a controlled test file. Do not expose credentials or complete signed URLs.
- [ ] The selected fix allows Telegram to retrieve the image and does not grant broader access to stored files. Its assumptions about the public endpoint are verified before deployment.
- [ ] Tests cover caption rendering, Telegram's photo payload, image delivery failure, and existing ordinary-message behavior. A manual Telegram check verifies the received image and caption.
- [ ] The initial text and image are sent through separate jobs; delivery order across those jobs is not guaranteed by the caption change. Any delivery-order guarantee requires a separately reviewed design.

## Skills & Rules
Load these skills:
- chatbotx-basecode
- feature-scaffold
- builder-ui-i18n
- drizzle-database
- business-data-access
- integration-channel
- security-review
- testing-workflow

Rules and invariants:
- All user-facing builder strings must use `useTranslations()` and have translations in the existing locale files (`en`, `es`, `pt-BR`, `pt-PT`).
- Builder actions and queries must use business services for database access; do not add direct `db` imports in `apps/builder`.
- Keep data access and mutations workspace-scoped. Personal replies must additionally be scoped to the creator; never expose another user's personal replies.
- Database schema changes require an inspected migration. Never run `db:migrate` without separate explicit approval.
- Preserve existing saved replies and image ownership validation when migrating and extending the feature.
- Follow the relevant existing tests and quality gates; do not weaken coverage thresholds.
- Do not add variable insertion/interpolation behavior beyond what is required by the ticket; the mockup's sample `{{nombre}}` is illustrative, not a variable-picker requirement.

## Do's and Don'ts
- Do reuse the existing saved-reply manager, composer, server actions, business service, and `createMessage` send path where they fit.
- Do make shortcut uniqueness safe at the persistence boundary as well as in the editor, so concurrent saves cannot create duplicates; inspect existing duplicates before applying a unique index.
- Do preserve rich-text structure through persistence and message composition rather than flattening it to plain text.
- Do map the supplied mockup's layout, palette, spacing, row hierarchy, validation states, and menu footer to existing builder UI conventions and RTL-safe logical classes.
- Do keep the slash-menu interaction accessible by keyboard and avoid moving focus away from the composer while it is open.
- Do not treat the supplied JSX demo as production implementation or copy its hardcoded sample data, identity, channel badge, counts, or placeholder content.
- Do not follow mockup behavior that conflicts with the written ticket, including substring matching or selecting a reply by sending it immediately.
- Do not store personal replies as workspace-wide replies or infer a user's scope from client-provided identity.
- Do not add unrelated refactors or dependencies.

## Docs to Update
- docs/context/feature/quick-replies.md

## Open Question
- The current `SavedReply` model has no scope field, and the April 2026 migration replaced its former user ownership with `workspaceId`; the November 2026 migration added nullable `createdById` without backfilling old rows. Legacy ownership is not reliably recoverable. Preserve their existing workspace-wide availability without presenting them as newly assigned to “Equipo” or “Mías” until a legacy display policy is approved.
- The editor allows 4096 characters of initial text, but the chat composer schema currently accepts only 1000. Resolve the reply-specific send and composer representation before coding so long replies are not truncated or rejected.
- The current WhatsApp outgoing handler sends attachment text and image as separate messages. The final text needs a caption-specific path so that other attachment sends keep their existing behavior.
