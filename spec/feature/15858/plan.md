# Plan: Quick Replies Editor and Chat Shortcut

## Approach

1. Extend saved replies with a name, optional explicit scope (`mine`/`team`), and a structured representation of the initial formatted text. Keep the existing plain `text` for list/search and legacy compatibility. Leave existing rows' scope unset: they remain available under “Todas” as legacy shared replies, without asserting that their historical creator or scope can be recovered. Do not backfill legacy names or scope by guessing. Add migration SQL only after inspecting for existing duplicate shortcuts; never apply the migration automatically.
2. Keep the current behavior that workspace members can edit shared replies. For new `mine` replies, scope list/read/send/mutate paths to their creator; legacy and team replies remain workspace-visible. Pass authenticated user identity to the service from the builder routes/actions. Handle the workspace-token API explicitly: it must not expose personal replies when it has no member identity. Do not add a new team-edit role gate in this ticket; record it as follow-up.
3. Enforce normalized shortcut uniqueness within the workspace, including existing legacy replies, independently of scope. Validate immediately in the editor and at the server boundary. Before choosing a unique database index, inspect existing values; do not silently rewrite collisions. Use the database enforcement strategy appropriate to the observed data, including concurrent create/update attempts.
4. Bring the manager/editor in line with the ticket and supplied JSX reference: name, shortcut, scope, ordered 12-button toolbar, grouped message box, image preview/removal, distinct counters, duplicate error/help text, resizable lower-right handle, list columns and scope filters. Use existing UI primitives, translations, and builder design tokens; do not copy the mockup's hardcoded text, counters, sample image, or chat shell.
5. Make `/` menu filtering prefix-only for shortcuts, retain slash-only all-results behavior, highlight and keyboard handling, add the name/excerpt/shortcut row, result count, footer hints, and an “Administrar respuestas” action that switches the existing `ChatLayout` tab. Selection stages a reply in `MessageInput` without sending it; preserve the initial text, formatted content, image and caption for explicit submit. Normal text-only insertion must remain editable. Keep selected reply draft scoped to its active conversation and clear it when the conversation changes.
6. Implement the WhatsApp-specific two-message path through the existing channel infrastructure: initial text, then a single image message with the final text as caption. Preserve the generic outgoing attachment behavior for unrelated messages. Guard the 24-hour window before the first part, and show partial-send feedback if a later part fails. Validate the 4096/1024 editor limits at the reply boundary; reconcile the composer’s current 1000-character message limit and formatting representation without changing limits for ordinary messages unintentionally.
7. Cover legacy-row reads, scope boundaries, token API, shortcut collisions/concurrency, editor validation, slash menu interactions, staged sends, WhatsApp caption mapping/window closure and non-reply attachments with focused tests. Then run lint, affected workspace typechecks and tests, and the coverage gate; document results and deviations at close.

## Files affected (expected)

- `packages/database/src/schema/saved-reply.ts`, relevant `packages/database/drizzle/<generated>/migration.sql`: name, scope, formatted-content storage and uniqueness strategy, preserving legacy rows.
- `packages/business/src/saved-reply/service.ts`: scoped list/read/mutations, uniqueness and image validation.
- `packages/database/src/schema/inbox-team.ts`, `packages/database/src/relations/save-reply.ts`, `packages/database/drizzle/20261111190655_saved_reply_inbox_teams/`: link team replies to the inbox team selected in the editor; migration resets pre-link team rows to legacy state.
- `packages/business/src/template/adapters/settings.ts`, `apps/builder/src/features/templates/queries/list-selectable-resources.ts`: exclude personal replies from workspace-wide template exports and the template picker, which have no individual member identity. Preserve legacy and team entries.
- `apps/builder/src/features/saved-replies/schema/{mutation,resource}.ts`, `queries/index.ts`, `api/{authorized,workspace-token}.ts`, `actions/{create,edit,delete,list,use-saved-reply-in-chat}.action.ts`: inputs, identity/scoping, return shapes and sending. Any existing direct `db` access touched here moves behind the service.
- `apps/builder/src/features/saved-replies/{quick-reply-editor,quick-replies-panel,quick-replies-popover,use-saved-reply-in-chat,saved-reply-manage}.tsx`, `provider/saved-reply-store.ts`: UI and draft/use flow, retaining existing entry points.
- `apps/builder/src/features/chat/chat-layout.tsx`, `apps/builder/src/features/messages/components/message-input.tsx`: manager tab navigation and composer staging.
- `apps/builder/src/features/saved-replies/provider/saved-reply-store-context.tsx`: reset the client-side saved-reply store on workspace changes so cached personal replies do not cross workspaces.
- `apps/builder/src/features/messages/schema/mutation.ts` and the smallest necessary send-path files; `integrations/whatsapp/src/handlers/message/outgoing-message/index.ts`: reply-specific message/caption mapping, without altering unrelated send behavior.
- `apps/builder/messages/{en,es,pt-BR,pt-PT}.json`; focused tests under `apps/builder/__tests__/`, `packages/business/__tests__/`, and `integrations/whatsapp/__tests__/`.
- `docs/context/feature/quick-replies.md`, `spec/feature/15858/{task,context}.md` at the appropriate phase.

File paths are an expected scope, not permission to edit them before this plan is approved. If integration changes require a wider cross-channel contract, stop and request a revised scope.

## Risk assessment

- **High**: introducing personal visibility in a previously workspace-wide surface can leak private replies if any list, token route, or ID-based send path is missed. Legacy replies have nullable creator information.
- **High**: `createMessageRequest` currently limits ordinary text to 1000 characters and WhatsApp currently sends message text separately from attachments; both conflict with the ticket's 4096-character first text and image caption. Test the channel mapping and unrelated sends.
- **Medium**: existing shortcut duplicates may prevent a unique index; inspect data before choosing the migration strategy, and never delete or silently rename existing data.
- **Medium**: structured formatting and two-part delivery must remain editable/previewable and support recovery from partial sends.

## Open questions and approval status

- **Team editing**: defer role-based rules; preserve current workspace-member editing behavior. Follow-up permission design is outside this ticket.
- **Legacy display**: proposed: leave old rows unclassified (`scope = NULL`), keep them workspace-visible in “Todas”, and show a neutral legacy/shared label in the manager. They remain available in the chat menu. Do not place them in the “Mías” or “Equipo” filter until scope is explicitly chosen.
- **Legacy name**: proposed: display a fallback from existing text/shortcut without rewriting the database; new/edited replies require a name.
- **Existing shortcut collisions**: inspect before defining the uniqueness constraint; if duplicates exist, stop and agree a cleanup plan rather than rewriting live data.
- **Approval status**: approved. After reviewing the proposed legacy treatment and confirming that saved replies remain workspace-isolated, the user said “ok empieza”. This approves implementation, not applying migrations or changing live data.

## Approval gate

Approve this plan explicitly before changing product code, generating migration files, or running tests. Migration application and any live-data cleanup require separate explicit approval even after plan approval.

## Formatted delivery follow-up (2026-11-17)

The editor persists a Tiptap document in `textDocument` and a plain rendering in
`text`. `MessageInput.stageSavedReply` copies `text` into the composer and
`createMessageAction` sends that plain string, so every format applied in the
editor is lost on delivery. The ticket objective calls for a formatted message,
so this is a functional gap, not cosmetic.

### Approach

1. Add a pure renderer in `packages/business/src/saved-reply/format.ts` that
   walks the stored document and returns a string for a target:
   - `whatsapp`: `*bold*`, `_italic_`, `~strike~`, triple-backtick monospace,
     `• ` / `1. ` list markers, `> ` quote prefix, `label (url)` for links.
   - `plain`: paragraphs joined with newlines, matching the current composer
     text so nothing changes for unsupported channels.
   The renderer must tolerate unknown or malformed nodes by falling back to text.
2. Apply it only inside the `savedReplyId` branch of `createMessageAction`,
   choosing the target from `contactInbox.channel`. Generic message sending keeps
   its current behavior untouched.
3. Preserve the advisor's edits: format only when the submitted text still
   matches the reply's stored `text`. When the text differs, send exactly what
   the advisor wrote. Carry an explicit `savedReplyDraftEdited` flag from the
   composer instead of inferring from string equality alone.
4. Escape marker characters that came from literal text so a reply that means to
   show `2 * 3` is not rendered as bold. Confirm the chosen escape strategy
   against real WhatsApp delivery before shipping.
5. Leave the image caption (`secondText`) plain: the editor does not format it.

### Files affected (expected)

- `packages/business/src/saved-reply/format.ts` and its tests.
- `apps/builder/src/features/messages/actions/create-message.action.ts`.
- `apps/builder/src/features/messages/schema/mutation.ts`,
  `apps/builder/src/features/messages/components/message-input.tsx` for the
  edited flag.
- `apps/builder/__tests__/`, `packages/business/__tests__/` for coverage;
  `docs/context/feature/quick-replies.md` and this ticket's artifacts at close.

### Risk assessment

- **Medium**: marker interpretation changes visible text when the reply contains
  `*`, `_`, `~` or backticks. Cover escaping with tests and a manual send.
- **Low**: renderer cost is negligible next to the existing upload path.
- **Low**: other channels keep the plain rendering, so no regression there.

### Open questions

- **Channel scope**: proposed WhatsApp only, since other integrations send plain
  text today. Extending formatting to Messenger or Telegram is separate work.
- **Composer display**: proposed keeping the plain text visible plus a short
  "will be sent with formatting" hint, so editing stays predictable.
- **Image caption formatting**: proposed out of scope; the caption field is a
  plain textarea.

### Approval gate

Approve this follow-up before editing code. It needs its own verification round
against a real WhatsApp send, and it must not alter ordinary messages or the
existing 4096/1024 limits.

**Status (2026-11-17)**: implemented with the recommended options — WhatsApp
only, plain text kept in the composer, formatting applied only when the advisor
did not rewrite the draft. Verified with renderer unit tests and the affected
typechecks; a real WhatsApp send still needs manual confirmation.
