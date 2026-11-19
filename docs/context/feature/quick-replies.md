# Quick replies (Respuestas rápidas)

## What this feature is

Saved replies let an advisor store reusable messages with an optional
`/atajo` shortcut and insert them into the chat composer. Replies can have
rich formatting, an image, and a short caption shown under the image.

## Scope model

A reply has one of three effective states:

- `scope = mine` — personal. Only the creator sees it, in the manager, in
  the slash menu, and through any send path.
- `scope = team` — linked to one inbox team (bandeja de entrada team)
  chosen in the editor (`inboxTeamId`). Only members of that team see and
  use it. Workspace superadmins see every team reply. The database CHECK
  `SavedReply_team_requires_inboxTeamId_check` forbids a team reply without
  a team. Editions without inbox teams, or workspaces that have none,
  disable the Equipo option in the editor.
- `scope = NULL` — legacy row from before scopes existed. It stays visible
  to the workspace in the manager's Todas tab with a neutral label and in
  the chat menu. It is not listed under Mías or Equipo. Editing a legacy
  reply requires choosing a scope. The second migration resets every
  pre-team-link `team` row to this state instead of guessing a team.

## Where the rules live

- `packages/business/src/saved-reply/service.ts` — the access boundary.
  `list` filters out another user's private rows; `findVisible` 404s on
  them; `update` scopes its WHERE by
  `scope IS NULL OR scope = team OR (scope = mine AND createdById = me)`.
  `delete` is creator-only unless the caller holds the explicit
  `manageSavedReplies` permission (`superAdmin` implies it), which extends
  deletion to `scope = team` and legacy rows created by others; personal
  rows of other users are never visible or deletable, even for superadmins.
  Shortcut uniqueness is normalized (case-insensitive, leading slash and
  spaces stripped) and enforced here plus by a unique index
  (`SavedReply_workspaceId_shortcut_normalized_key`). On a collision with
  someone else's private reply, the error names no one and the editor shows
  the generic message.
- `apps/builder/src/features/saved-replies/queries/index.ts` and
  `api/authorized.ts` — the builder list passes the caller's user id.
- `api/workspace-token.ts` — the workspace token API has no member
  identity, so it receives no user id and gets only legacy rows.
- `packages/business/src/template/adapters/settings.ts` and
  `apps/builder/src/features/templates/queries/list-selectable-resources.ts`
  — template export/install and the template picker are workspace-wide
  surfaces with no viewer identity; personal and team rows are excluded
  there too. Only legacy rows can be exported.

## Editor

- Fields in order: name, shortcut, scope, message.
- 12 toolbar controls: undo, redo, bold, italic, strikethrough, monospaced,
  bulleted list, numbered list, quote, link, image, emoji.
- First text: 4096 characters. Caption below the image: 1024.
- Image: JPEG or PNG up to 5 MB. Replacing means removing and uploading
  again; there is no direct swap.
- Formatting is saved as a Tiptap JSON document in `textDocument` and
  restored on edit. The plain `text` column stays for list/search and for
  channels without markers.
- The message box resizes by dragging its lower-right corner.

## Chat insertion

Typing `/` opens the menu above the composer. Text after the slash filters
by shortcut prefix only, case-insensitive. Enter inserts the reply into the
composer without sending; the advisor edits and submits explicitly. A
reply with an image keeps the image and caption staged with it. The menu
footer opens the Respuestas rápidas tab.

## Sending

A staged reply without an image sends as the normal message flow. For
WhatsApp, a reply with an image queues exactly two messages: the first
text, then the image with the caption as its footer. The WhatsApp handler
recognizes the `savedReplyImageCaption` content attribute and emits one
image message with the caption; ordinary text+media messages keep their
previous mapping. If the 24-hour window is closed, no part is queued and
the user gets the window-closed notice. A part that fails to enqueue stops
the rest and reports partial delivery.

Formatting travels with the message. `renderSavedReplyText`
(`packages/business/src/saved-reply/format.ts`) turns the stored Tiptap
document into WhatsApp markers (`*bold*`, `_italic_`, `~strike~`,
```monospace```, `•`/`1.` lists, `>` quotes, `label (url)` links). The send
action applies it only when the advisor did not rewrite the composer text;
an edited draft goes out exactly as typed. Other channels keep the plain
rendering. Literal marker characters get a zero-width space after them so
`2 * 3` is not read as bold. The image caption stays plain because the
editor does not format it.

The composer still shows the plain text, so editing stays predictable; the
formatted version is what the recipient sees on WhatsApp.

Telegram uses the same two-part mapping but sends the second part as one
photo whose caption is the final text: the handler skips the standalone
text message for a row marked `savedReplyImageCaption` and passes its text
as `caption`. In the chat history, a marked row renders the image first and
the final text under it; every other message keeps text before attachments.

## Known gaps

- Editing permissions for team replies are not differentiated yet.
- Link marks that Tiptap splits across several inline nodes would repeat the
  URL once per fragment; real documents group the run, so this is a known
  edge case, not a blocker.
- `use-saved-reply-in-chat.tsx` and its confirm dialog remain in the tree
  but are no longer wired; the composer stages instead of confirming.

## Redmine feedback refinements (2026-11-13)

- The manager header includes the chat hint, its scope filters use a segmented
  control, and the list keeps the editor inline under the selected row. New
  replies open an inline editor above the rows.
- The manager uses “Alcance” and scope chips, labels the action column, and
  places its “Mostrando X de Y” count below the table.
- The editor places name, shortcut, and scope in one row. Its message label is
  required; the toolbar and message, image, and caption share the resizable
  message box. The primary character counter sits at the bottom of that box.
- Image previews use a local object URL until the save action returns the
  server-resolved download URL, avoiding reliance on the uploader's public URL
  for the immediate preview. The visible upload action is the toolbar image
  button; rejected file type/size and save feedback use translated copy.
- The emoji picker loads Spanish or Portuguese emoji data on demand. Undo and
  redo are disabled unless the Tiptap history has a matching operation.
