# Chat configuration (ticket 15917)

## Delivered

- Single “Configuración Chat” settings page inside the existing settings layout (superAdmin), with the settings tab active.
- Sidebar “Configuración” group after “Variables globales”, containing Ajustes and Horarios de atención with their existing permissions and scheduled-deletion rules.
- Workspace queues: specific queues are 1:1 linked to inbox teams. Creating a queue creates an empty team with the same name in one transaction. The readable queue ID is immutable and unique per workspace. Queue configuration stores parameters (optionally “use defaults”), an optional session time limit, optional automatic tag, and transfer mode (`all`, `none`, `specific`) with workspace-validated destinations.
- Queue deletion keeps its team and conversations. A team with a linked queue cannot be deleted. A queue still restricted by a conversation type cannot be deleted.
- General queue: human-attention requests without a team are tracked through `Conversation.humanAttentionWaiting`. General waiting conversations are counted on the settings page. Bot-only conversations and generic bot pauses never set this flag. Taking a conversation clears it; releasing or queueing sets it.
- Conversation types: workspace CRUD with readable immutable ID, name, queue restriction (`all` or specific queues) and a persisted segment label. Segment selection is metadata only; `condition` remains null and there is no evaluation or assignment behavior.
- Workspace-wide chat behavior switches, defaulting to legacy behavior:
  - Prioritize agents with fewer queues: in the auto-assign flow step, user-only candidate sets are ordered by inbox-team membership count, then conversation count.
  - Direct assignment to the replying agent: a reply by a workspace agent claims a fully unassigned conversation atomically.
  - Mark as read only on reply: viewing a conversation no longer advances `agentLastReadAt`; sending a reply does.
- Queue timeouts: 120 s by default after the last customer message and 300 s by default after the last advisor message. Explicit queue values override these defaults, and zero disables the warning for that direction. At the threshold, the conversation row shows a persistent “timeout reached” warning for its current message cycle. It appears in the assigned advisor's inbox or, while unassigned, in the source queue's inbox; the next message resets the cycle. Bot, system and API messages do not start an advisor timeout cycle. This does not run an intention or create a separate push notification.
- Inactivity markers per workspace + country: four modes, editable green/yellow/red thresholds (gray stored and previewed), strict server validation `red > yellow`, discard/save, per-country drafts and timeline previews. Ranges display gray from `0:00` to gray threshold minus one, green from gray threshold to yellow minus one, yellow from yellow to red minus one and red inclusively from its threshold. Unanswered customer messages color live conversation cards per the configured country and thresholds; gray is never a live color.
- Business-hours schedules created with a configured workspace country are prefilled with that country's national public holidays for the current local year, determined using the workspace timezone. The existing manual holiday editor remains available. Unknown/unsupported countries produce no prefilled dates; existing schedules are not backfilled and do not receive automatic yearly updates. Regional holidays and file import are out of scope.

## Verification

- `pnpm lint`: passes (five size warnings for generated drizzle snapshots).
- Type checks: database, business, worker and builder pass (with increased Node heap for the large packages).
- Full suites: database 555 passed; business 1828 passed; builder 2920 passed (435 test files).
- `drizzle-kit check`: passes.
- i18n check: no missing or invalid translations.
- Focused component/action tests cover queue dialogs and actions, marker validation/drafts/actions, workspace switches, sidebar grouping, human-attention helpers, reply assignment, and the pure auto-assign priority picker.
- Business-hours holiday tests cover Argentina and Colombia national dates, workspace-local year selection at New Year, unsupported/unknown countries, and preserving manually supplied dates. `date-holidays` data attribution is recorded in `THIRD_PARTY_NOTICES.md`.
- Full business-package coverage remains below the repository's 80% global threshold (62.32% lines); focused coverage for the new national-holiday helper is 90.9% statements/lines and 100% branches/functions.
- Follow-up UI alignment and persistence: the queue table/dialog expose the separate optional session time limit; conversation types save/display segment keys; inactivity markers now use a timeline and compact per-color preview rows. Focused tests cover queue persistence/validation and segment persistence/validation.
- Focused coverage for `attention-timeout.ts`, `draft.ts` and `waiting-marker.ts`: 96.29% statements, 92.53% branches and 100% functions. The full builder coverage run still fails the repository's 80% global threshold (27.62% lines, 19.72% functions, 27.77% branches, 27.54% statements across the existing app source).
- Browser-based visual and keyboard review remains pending (Figma inspection was unavailable).

## Known limitations (not guessed)

- **Queue capacity, skill checks, prioritization beyond auto-assign and automatic tagging are stored but not enforced by runtime.** Timeouts are the approved exception: they surface a persistent warning on the conversation row at the configured threshold, without executing an intention or sending a separate notification.
- **Session time limit** is persisted independently from average session time, but has no runtime enforcement or agreed timeout effect.
- **Automatic tag** is stored as a reference. Existing tags attach to contacts, not conversations, and applying them on queue entry would affect contacts and trigger tag events; the exact semantics need confirmation.
- **Conversation types have no assignment/evaluation runtime.** No entity assigns a type to a conversation in this ticket, so types are configured but not applied.
- **Segment evaluation** is not implemented: there is no segment entity or condition-evaluation contract. Stored selection does not filter or assign conversations.
- **Imports** (queues/types) are disabled with an explanation. Botmaker documents TSV imports but not the exact template columns or compatibility.
- **Inactivity marker boundaries**: green/yellow/red use “at or above”; gray has no live effect. Country resolution uses the existing contact country/phone resolver; conversations without a reliable country get no marker.
- **Auto-resume of the bot** (24h) does not cancel a pending human-attention request. Explicit policy is still pending.
- **No migration was applied during the follow-up implementation.** The newest migration is written and reviewed; applying it remains pending explicit approval. The migration chain includes:
  - `20261126230542_attention_queue_configuration`
  - `20261126232200_human_attention_waiting`
  - `20261127031746_chat_settings_conversation_types_inactivity_markers`
  - `20261127151349_preserve_human_attention_queue_team`
  - `20261127191435_chat_session_timeout_and_conversation_segments`
- Visual comparison against Figma was unavailable (MCP/account limit). Browser-based visual and keyboard review remains pending.
