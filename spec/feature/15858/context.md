# Context: Quick Replies Editor and Chat Shortcut

## Summary

Implemented the ticket 15858 scope from `plan.md`: saved-reply names and
personal/team scopes, the editor fields and limits, prefix-only slash
filtering, composer staging instead of immediate sends, WhatsApp
image+caption delivery, and the privacy boundary for personal replies
across list, send, token API, and template surfaces.

After the first pass, the user connected the Equipo scope to the inbox
teams (bandeja de entrada teams): a team reply now belongs to one specific
inbox team chosen in the editor, and only that team's members see it.
Editions without inbox teams disable the Equipo scope. Pre-link `team`
rows are reset to the legacy state by a second migration instead of
guessing a team.

## Files changed

- `packages/database/src/partials/saved-reply.ts` (new) — `savedReplyScopes` enum.
- `packages/database/src/partials/index.ts` — exports the new partial.
- `packages/database/src/schema/saved-reply.ts` — adds `scope`, `name`,
  `textDocument`, and the normalized shortcut unique index.
- `packages/database/drizzle/20261111151657_saved_reply_scopes/` (new) —
  migration with a duplicate-shortcut preflight that aborts instead of
  rewriting data. Not applied.
- `packages/business/src/saved-reply/service.ts` — scoped list/find/update/
  delete, content validation, shortcut normalization and collision handling.
- `packages/business/src/saved-reply/__tests__/service.test.ts` — updated
  and extended.
- `packages/business/src/template/adapters/settings.ts` — excludes private
  replies from template exports; keeps name/scope/textDocument on entries.
- `packages/business/__tests__/template-settings-adapter.test.ts` — new
  collector test.
- `apps/builder/src/features/saved-replies/` — editor, panel, popover,
  manage palette, store provider, queries, actions, APIs, schemas.
- `apps/builder/src/features/chat/chat-layout.tsx` — tab wiring and staging.
- `apps/builder/src/features/messages/` — composer staging, send action
  `sendSavedReplyParts`, request schema, input menu.
- `apps/builder/src/features/templates/queries/list-selectable-resources.ts` —
  template picker lists through the service (no private rows).
- `apps/builder/messages/{en,es,pt-BR,pt-PT}.json` — new keys in the four
  shipped locales.
- `integrations/whatsapp/src/handlers/message/outgoing-message/index.ts` —
  `savedReplyImageCaption` maps to one image message with caption.
- `integrations/whatsapp/__tests__/saved-reply-image-caption.test.ts` (new).
- `apps/builder/__tests__/quick-replies-panel.test.tsx` (new),
  `apps/builder/__tests__/quick-replies-popover.test.tsx` (new).
- `docs/context/feature/quick-replies.md` (new).

## Tests run

- `pnpm lint` — passed (agent instructions, turbo lint, ultracite check).
- `pnpm --filter builder check-types` — passed.
- `pnpm --filter @chatbotx.io/business check-types` — passed.
- `pnpm --filter @chatbotx.io/database check-types` — passed.
- `pnpm --filter @chatbotx.io/integration-whatsapp check-types` — passed.
- `pnpm --filter @chatbotx.io/database db:check-drift` — passed; the
  migration chain matches the schema.
- Targeted tests — passed: builder 26, whatsapp 2, business 22.
- The builder full suite shows 4 failures in `broadcasts-calendar.test.tsx`
  (calendar chips and act-environment warnings), unrelated to this change.

## Deviations from plan

- `use-saved-reply-in-chat.tsx` and its confirm dialog are no longer wired;
  the composer stages directly. The files remain in the tree.
- The workspace-token API needed no code change: it already lists without a
  user id, and the service now excludes personal rows in that case.
- A new unique index required a duplicate-shortcut preflight in the
  migration SQL so existing data is never rewritten or dropped.

## Subagents executed

- feature-integration (UI): editor, panel, scope tabs, locales.
- feature-integration (chat/send): popover, composer staging, send path,
  WhatsApp mapping, tests.

## Next steps / blockers

- The migration `20261111151657_saved_reply_scopes` was applied with user
  approval; the preflight found no duplicate shortcuts, so no data cleanup
  was needed.
- Deferred follow-up: role-based permissions for editing team replies.

## Additional scope delivered alongside this ticket

Global variables (`BotField`) now support the `json` type, are always stored
uppercase, and cannot share a name with a contact field in either direction.
JavaScript steps resolve a global by NAME (`{{CONFIGURACION}}`) and receive a
`json` value as a real object, so it can be destructured. See
`docs/context/feature/global-variables.md`.

Migration `20261111205120_global_variables_json_uppercase` adds the enum value,
renames legacy names to uppercase (failing loudly with the offending rows if two
would collide), and adds the uppercase CHECK plus the per-workspace unique name
index. Read-only preflight on the configured database: 3 globals, 0 renames
needed, 0 collisions. **Not applied yet.**

## How to test

- Manager: create a reply with name, shortcut, scope and an image; verify
  the 12 toolbar controls, the 4096/1024 counters, duplicate shortcut
  error, and image remove-before-replace.
- Chat: type `/` and filter by shortcut prefix; Enter stages without
  sending; the image and caption stay editable; submit sends.
- WhatsApp: reply with image goes out as two messages, the second being
  the image with the caption as footer. Reply without image sends one text.
- Scopes: a second member sees only team and legacy replies; their own
  personal replies stay hidden from the other member.

## Redmine feedback follow-up (2026-11-13)

Applied the review notes from journal 69235 to the existing feature:

- Added the manager subtitle and segmented scope filters; moved create/edit
  forms into the table, added the visible Actions heading and scope chips, and
  moved the filtered/total count below the list.
- Put name, shortcut, and scope on one row; marked Message required; grouped
  the formatting toolbar, initial text, image, and caption in one resizable
  box. The primary counter is at the bottom-right of the box.
- Removed the separate “Attach image” button. The toolbar image button now
  previews the uploaded file through a local object URL until the save response
  supplies its server-resolved download URL. File rejection and save messages
  use translated copy, and the emoji picker loads locale data on demand.
- Disabled Undo/Redo when Tiptap reports no corresponding history operation.

Validation for this follow-up: `pnpm lint` passed; Builder typecheck passed;
focused quick-replies panel and popover tests passed (10 tests); and
`pnpm --filter builder build` completed. The build reports existing Edge
Runtime warnings for `node:crypto` and `node:net` in auth modules, outside the
saved-replies changes.

## Creator-only deletion follow-up (2026-11-17)

- Redmine journal 69313 limits deletion to the reply's creator. The manager hides
  deletion for other users and the service checks creator and workspace before
  deleting.
- A new granular permission, `manageSavedReplies`, extends deletion to shared
  (`team`) and legacy replies created by others. It is explicit and optional in
  the member permissions JSON, so existing rows keep parsing and an absent key
  denies the action. `superAdmin` implies it through `hasWorkspacePermission`,
  which leaves room for future roles to receive only this permission.
- Personal replies of other users are never listed, staged or deleted, with or
  without the permission.
- Legacy shortcuts with a stored leading slash match both the chat filter and
  the manager search. Rejected uploads display an error without blocking a valid
  text-only reply. The primary character counter appears at the bottom of the
  editor, retaining the caption counter and both limits.
- Validation: 32 service tests, 8 panel tests, i18n check and both affected
  typechecks passed. A real WhatsApp send remains manual.

## Formatted delivery (2026-11-17)

- `renderSavedReplyText` converts the stored Tiptap document into WhatsApp
  markers (`*bold*`, `_italic_`, `~strike~`, monospace, lists, quotes, links).
  Applied in the saved-reply branch of `createMessageAction` only when the
  submitted text still matches the reply's plain text; an edited draft goes out
  as typed. Other channels keep the plain rendering.
- Literal marker characters get a zero-width space after them so `2 * 3` is not
  interpreted as bold. The composer keeps the plain text.
- Verified with renderer unit tests. A real WhatsApp send still needs manual
  confirmation before the ticket closes.

## Telegram caption ordering follow-up (2026-11-19)

- `message-item.tsx` now renders attachments before the message text when the
  row carries `savedReplyImageCaption`, so a saved reply shows the image and
  then the final text. Unmarked messages keep text before attachments.
- The Telegram `sendMessage` handler treats the marked row as one photo: it
  skips the standalone text message and passes the final text as the photo
  `caption`. Ordinary text-plus-image messages stay as two provider messages.
- The image delivery error seen on 2026-11-18 did not reproduce on the
  2026-11-19 manual check; the public URL reached Telegram without a code
  change, so the earlier failure was environmental.
- Files: `apps/builder/src/features/messages/components/message-item.tsx`,
  `integrations/telegram/src/handlers/message/outgoing-message/index.ts`,
  tests in `apps/builder/__tests__/message-item-attachments.test.tsx` and
  `integrations/telegram/__tests__/saved-reply-image-caption.test.ts`.
- Validation: both test files pass (8 tests), Telegram and Builder typechecks
  pass, and Ultracite reports no issues on the touched files.
