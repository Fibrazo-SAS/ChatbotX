# Plan: Chat configuration, queues, conversation types and markers

## Status and approval gate

- Specification: approved by the user.
- Plan: approved by the user for implementation with the queue/team approach described below.
- Approval covers local implementation and verification. The follow-up branch was explicitly authorized by the user. It does not authorize applying migrations to persistent databases, production access, committing, pushing or opening a PR.
- Open decisions must be resolved before implementing the affected behavior. Approval does not select an answer to the unresolved questions.

## Findings

- `apps/builder/src/components/app-sidebar.tsx` lists business hours and settings separately. Each has its own permission; scheduled-for-deletion workspaces have a specific exception for general settings. The grouped menu must preserve both rules.
- `apps/builder/src/components/nav-main.tsx` renders a flat list even though its item type has an `items` field. The builder sidebar needs an explicit grouped navigation implementation, including collapsed and mobile states.
- `packages/database/src/schema/inbox-team.ts` defines workspace-scoped inbox teams with a name. `assignToQueueForAdvisor` and `transitionAdvisorAssignment` currently assign conversations to an `InboxTeam` using `assignedInboxTeamId`. This is a candidate integration point, not proof that the requested queue and an inbox team are the same entity.
- `ConversationItem` calls `readConversationAction` when it becomes active; that action updates `agentLastReadAt`. The read-on-reply switch therefore affects an existing inbox flow and cannot be implemented only in the settings screen.
- `resolveConversationCountryCode` resolves a two-letter contact country or derives it from an international phone number; it can return `null`. It currently serves the conversation-row flag. Its suitability for applying country-specific chat settings is not yet established.
- The supplied prototypes keep their data in React state, use sample records, and contain demonstration controls. They are visual references, not an implementation to copy.
- The current unassigned filter checks that both agent and inbox-team assignments are null; it does not distinguish bot-only conversations from requests for human attention.
- `conversationService.disableBotState` emits a transfer-to-human event and is used by the disable-bot flow step, trigger handling and builder actions. It also disables the bot and sets a resume time; the event alone does not persist an independent waiting-for-human state. Each caller's intent must be verified before treating it as a queue-entry signal.
- A conversation's queue filter currently matches `assignedInboxTeamId`. Taking a conversation assigns the agent and clears the team assignment, so keeping queue identity after takeover would require an explicit design rather than assuming it is retained today.
- Explicit human-handoff entry points include the AI `connectUserToHuman` tool, rich-response `transfer_conversation_to` action and `transferConversationToHuman` trigger action. Generic bot-disable paths include the flow step and post-agent-reply behavior; they must not all create human demand.
- Existing tags are attached to contacts. Applying a tag to a contact when a conversation enters a queue would have a wider scope than the ticket's conversation-tag wording and needs confirmation.
- Botmaker's public reference explains that imports use TSV files with a downloadable template: https://help.botmaker.com/es/help/4155970842538149803. It does not establish ChatBotX column names or compatibility with an existing export, so any new template must state its contract explicitly.
- Botmaker's inactivity reference requires selecting a target intention for user and agent timeout actions: https://help.botmaker.com/es/help/3454200392136194256. The ticket's queue dialog supplies durations but no target intention/flow. Running an arbitrary flow or closing conversations on timeout is not justified by those durations alone.

## Product clarification added during review

Federico identified a case not explicitly covered by the ticket: some conversations are resolved entirely by the bot and must not be treated as waiting for a person.

- Bot-only conversations do not enter a human queue just because they lack an agent or team.
- A request for human attention enters General when no team is specified, or the corresponding team queue when one is specified.
- Once an agent takes the conversation, it is no longer waiting in the queue.
- Do not move existing conversations in bulk or interpret `botEnabled` or missing assignments alone as a human-attention request. The implementation must identify and test an explicit handoff signal and its transitions.
- Team deletion is blocked while a queue is linked. Deleting a queue configuration preserves its team and conversations; removing a permitted transfer destination must never broaden a specific-queues rule to allow all queues. These safeguards were agreed during review and recorded in Redmine.

The exact storage and integration with current inbox filters remain part of the plan design. This clarification does not by itself approve changing existing data, permissions or visibility.

## Approach

### Addendum: national holidays for new business-hours schedules

- Use the existing workspace `targetCountry` and `timezone`; do not introduce a region field or alter the workspace settings model.
- Generate the national public-holiday dates for the current calendar year in the workspace timezone when creating a new schedule. Store them in the schedule's existing `holidays` JSON field, so the existing evaluator and editor continue to work.
- Preserve an explicitly supplied holiday list, and return an empty list when the workspace country is unknown, unsupported, or has no national public holidays. Country-data lookup failures must not block schedule creation.
- Retain existing manual add/remove controls. Existing schedules are not backfilled and do not receive automatic yearly updates.
- Use `date-holidays@3.39.2`: its Node engine supports the repository's Node 24 baseline, and its country dataset covers Argentina and Colombia. Record the package's CC BY-SA 4.0 data attribution in `THIRD_PARTY_NOTICES.md`; package code is ISC. No database migration is needed.
- Verify the generated dates for Argentina and Colombia, timezone year-boundary behavior, unsupported-country fallback, manual date preservation, and the existing business-hours runtime check.

### 1. Resolve product contracts and ownership

- Agree on the blocked decisions below and update the plan with the answers before coding the affected areas.
- Trace the existing settings layout, workspace authorization, segment and tag data, inbox-team lifecycle, bot-to-human handoff, message send path and conversation updates. Identify the explicit human-attention signal and document where existing behavior can be reused and where new storage or logic is required.
- Link specific attention queues to existing inbox teams. Treat General as the human-attention waiting queue without a specific team. Preserve existing assignments and edition/permission behavior; the precise storage mapping must not alter existing records.
- Define an import contract and deletion policy before presenting operational import or bulk-delete controls.

### 2. Storage and business boundaries

- Design workspace-scoped queue, type and settings persistence against the agreed model. Add database constraints for identity, valid relationships and relevant uniqueness; validate referenced queues, tags and segments within the workspace.
- Store country-specific marker configuration separately by workspace and country, with server-side threshold validation. Define the scope of each switch and the marker mode according to the product decision.
- Use `packages/business` services and database repositories for reads and mutations. Preserve current behavior for existing workspaces and do not seed the prototypes' example data.
- If schema changes are required, write and review migration files and relation registrations. Do not run migrations against persistent databases without separate authorization for the target; disposable test databases may be used only after their isolation is verified.
- Keep create/update/delete operations atomic where related records change; handle conflicting edits and deletion dependencies according to the approved contracts.

### 3. Settings page and sidebar

- Add the chat configuration page to the existing workspace settings layout and permissions. Use shared UI components, the project's form conventions and translations in the supported message files.
- Render the sections in ticket order, without the two internal tabs. Build queue and type tables, search, pagination, dialogs and their required selection/validation states using real workspace data.
- Implement the marker selector, per-country draft state, timeline, previews, error messages and save/discard behavior. Do not copy the prototypes' hardcoded example values or demonstration-state controls.
- Group settings and business hours after global variables. Filter children individually by their existing permissions, preserve the deletion-grace exception and ensure navigation remains usable when collapsed or on mobile.
- Keep the gray note and proposed preview visible as required by the ticket; implement its effect on live cards only if the product decision approves it.

### 4. Apply approved runtime behavior

- Integrate allowed queue transfers and skill checks at the server-side transition boundary, preserving optimistic conflict checks and event publication. Integrate slots, prioritization, tagging and timeout behavior only after their operational definitions and ownership are established.
- Integrate direct assignment at the real agent-message path with an atomic unassigned check, retaining existing assignments and avoiding duplicate transitions under concurrent replies.
- Use the agreed human-attention signal for queue entry and exit. Exclude bot-only conversations from human waiting counts, while preserving existing conversation visibility and supporting explicit bot-to-human and human-to-bot transitions.
- Preserve an unknown/unclassified state for historical conversations; never backfill human demand from missing assignment or bot status. Use explicit intent at confirmed handoff entry points, and update waiting state atomically with agent takeover. Distinguish explicit return to bot from automatic bot resumption; the latter's effect on pending requests remains unresolved.
- Integrate read-on-reply with the existing active-conversation read path and the actual agent send path. Do not change unrelated explicit mark-read actions without a confirmed requirement.
- Integrate approved inactivity modes and country-specific thresholds with conversation-card data and rendering. Define missing-country fallback, time origins, reset semantics, format and boundary inclusivity before implementation.
- Keep timer, worker and message side effects retry-safe; any new worker must follow the workspace owner guard and project concurrency rules.

### 5. Verification and close

- Add focused tests for workspace authorization and isolation, database constraints, queue/type CRUD, immutable IDs, safe deletion, transfer rules and concurrency.
- Test marker country isolation, saved versus unsaved state, threshold boundaries, disabled save, server validation and real conversation-card output. Cover missing-country behavior once agreed.
- Test sidebar permissions, active routes, collapsed/mobile navigation, dialogs, selection controls, read-on-reply and direct-assignment flows.
- Test bot-only conversations, explicit human handoff to General and a team, agent takeover, and return to bot without treating an unassigned bot conversation as human demand.
- Run targeted tests first, then type checks for affected workspaces, `pnpm lint` and relevant test/coverage gates. Verify effective database targets before any data-writing tests.
- Perform visual and keyboard review of the requested states against the references. Starting a local server is a separate action requiring authorization for the target.
- Write `spec/feature/15917/task.md` after plan approval; complete `context.md` and `docs/context/feature/chat-configuration.md` at iteration close. Do not stage, commit or push unless explicitly requested.

## Expected files and areas

The final file list depends on the model and product decisions; these are affected areas, not a promise that each will change:

| Area | Expected work |
| --- | --- |
| `apps/builder/src/components/app-sidebar.tsx`, `nav-main.tsx` | Grouped navigation, child permissions, active and collapsed states. |
| `apps/builder/src/app/space/[workspaceId]/(settings)/settings/` | Register the page in the existing settings layout and route. |
| `apps/builder/src/features/` | Chat-configuration UI, actions, queries, schemas and translations integration. |
| `packages/business/src/business-hours/` | Generate national public-holiday dates from workspace country and timezone during schedule creation. |
| `packages/business/package.json`, `pnpm-lock.yaml`, `THIRD_PARTY_NOTICES.md` | Add `date-holidays@3.39.2` and its CC BY-SA 4.0 data attribution. |
| `apps/builder/messages/` | Add or reuse localized copy across supported locales. |
| `packages/database/src/schema/`, `relations/`, repositories and migrations | Workspace-scoped storage and constraints if the approved data model requires them. |
| `packages/business/src/` | Queue, type, settings and conversation behavior using existing domain boundaries. |
| `apps/builder/src/features/conversations/`, `features/messages/` | Existing card, read and agent-message integration where required. |
| `apps/worker/`, `packages/worker-config/` | Only if the approved timeout or assignment semantics require background processing. |
| Affected workspace `__tests__/` directories | Unit, component, authorization, integration and concurrency tests. |
| `docs/context/feature/chat-configuration.md` | Agreed behavior and operational notes. |

The national-holiday follow-up adds the explicitly approved `date-holidays@3.39.2` dependency; no other dependency additions are planned.

## Risk assessment

**High**: The requested settings can affect real conversation assignment, read status, timing, transfers and tenant data. Incorrect mappings or defaults could change existing workspaces or lose configuration.

- Preserve existing assignment transitions and handle simultaneous replies and transfers.
- Enforce authorization and workspace ownership at every mutation and reference lookup.
- Validate settings server-side and avoid cross-country overwrites.
- Do not infer country silently when the existing resolver returns `null`; agree on a fallback.
- Treat import and deletion as data-affecting operations with explicit validation and confirmed dependency handling.
- Review any migration and its rollout independently; do not apply it as part of this planning phase.

## Decisions and remaining limits

1. Gray: preview/configuration only; never applied as a live card color (per ticket).
2. Queues: specific queues linked 1:1 to inbox teams; General is unassigned human-attention waiting. Existing assignments untouched.
3. Switches and marker mode: workspace-wide; marker thresholds per country. Unsaved marker drafts are kept per country.
4. Country: existing contact-country/phone resolver; unknown means no marker. Markers only exist for countries with saved rows.
5. Boundaries: gray displays `0:00` through gray threshold minus one; green starts at gray and ends before yellow; yellow starts at yellow and ends before red; red applies inclusively from its threshold. Gray itself has no live color effect.
6. Capacity, automatic tagging and transfer skill checks are not enforced; prioritization applies to user candidates in auto-assign. Queue timeouts use 120 s for the last contact message and 300 s for the last advisor message when the queue uses defaults; explicit queue values override them. They show a persistent warning on the conversation row, routed by assigned advisor or source queue, and reset on the next message. They never execute an intention or send a separate push notification.
7. Types: segment selection is persisted as metadata (including `Ninguna`); it does not filter conversations, change assignment, or evaluate conditions. No segment entity or evaluation contract exists. Conversation-type `condition` remains null.
8. Imports: disabled until a template/contract is agreed. Dependent queue references block deletion rather than widening restrictions.
9. Human attention: explicit handoff entry points set `humanAttentionWaiting`; generic bot pauses and bot-only conversations do not. Auto-resume does not clear pending waiting.
10. Migration application and browser visual review remain pending.

## Approval

The user approved the implementation approach: link specific queues to existing teams and use General for requests for human attention without a team. Consult the user before guessing any remaining product rule that blocks implementation.
