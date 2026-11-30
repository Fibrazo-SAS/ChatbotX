# Iteration Context: Chat configuration

## Summary

Implemented the approved chat-configuration scope for Redmine #15917: grouped settings navigation, workspace-scoped queues and conversation types, chat switches, country-specific inactivity markers, explicit human-attention state, assignment behavior and advisory queue-timeout warnings.

Queue timeout warnings use 120 seconds after a customer's last message and 300 seconds after an advisor's last message when queue values are unset; explicit values override those defaults and zero disables that direction. The warning is derived from the latest message cycle and remains on the conversation row until another message. It is visible through the assigned advisor's inbox or the unassigned conversation's source queue. Timeouts do not execute intentions or send a separate push notification. The source queue is retained when an advisor takes a waiting conversation.

Argentina's displayed marker ranges now match the agreed boundaries. Gray remains preview-only. Four migrations were generated and checked, but none was applied. A detailed public progress note was added to Redmine #15917.

## Files Changed

- Builder navigation and route: `apps/builder/src/app/space/[workspaceId]/layout.tsx`, `apps/builder/src/app/space/[workspaceId]/(settings)/settings/tab.tsx`, `apps/builder/src/app/space/[workspaceId]/(settings)/settings/chat/page.tsx`, `apps/builder/src/components/app-sidebar.tsx`, `apps/builder/src/components/nav-main.tsx`.
- Builder translations: `apps/builder/messages/{en,es,pt-BR,pt-PT}.json`.
- Queue and chat configuration UI/actions/queries: `apps/builder/src/features/attention-queues/{actions/index.ts,queries/general.ts,queries/index.ts,queries/tags.ts,schema/action.ts}`, `apps/builder/src/features/chat-settings/{actions/settings.ts,attention-queues-settings.tsx,attention-queues.tsx,chat-behavior-settings.tsx,chat-behavior-switch.tsx,chat-settings-info.tsx,provider/chat-settings-context.tsx,queries/settings.ts,__tests__/attention-queues.test.tsx}`.
- Conversation types: `apps/builder/src/features/conversation-types/{actions/index.ts,actions/mutation-result.ts,conversation-types-client.tsx,conversation-types-section.tsx,conversation-types.tsx,queries/index.ts,schema/action.ts,type-dialog.tsx}`.
- Markers and conversation rows: `apps/builder/src/features/inactivity-markers/{actions/index.ts,draft.ts,inactivity-marker-settings.tsx,inactivity-markers.tsx,queries/index.ts,schema/action.ts}`, `apps/builder/src/features/conversations/{actions/read-conversation.action.ts,conversation-item.tsx,queries/attention-timeout.ts,queries/list-conversations.query.ts,schema/resource.ts,utils/waiting-marker.ts,utils/__tests__/waiting-marker.test.ts}`.
- Builder tests: `apps/builder/__tests__/{attention-queue-actions.test.ts,attention-queues-settings.test.tsx,attention-timeout.test.ts,chat-behavior-switch.test.tsx,chat-settings-page.test.tsx,configuration-sidebar.test.tsx,create-message-action.test.ts,create-message-assignment.test.ts,inactivity-marker-actions.test.ts,inactivity-marker-draft.test.ts,list-conversations-ad-referral.test.ts,list-conversations-query.test.ts}`.
- Worker assignment/handoff: `apps/worker/src/integration/handlers/{auto-assign-priority.ts,step-handlers.ts}`, `apps/worker/src/trigger/services/{action-executor.ts,handoff-executor.service.ts}`, `apps/worker/__tests__/{action-executor-contact-inbox-attribution.test.ts,auto-assign-priority.test.ts,handoff-executor.test.ts,trigger-action-executor-bot-field.test.ts}`.
- Business services: `packages/business/src/attention-queue/{index.ts,service.ts}`, `chat-settings/{index.ts,service.ts}`, `conversation/{advisor-assignment.ts,human-attention.ts,service.ts}`, `conversation-type/{index.ts,service.ts}`, `enterprise/inbox-team/service.ts`, `inactivity-marker/{index.ts,service.ts}`, `packages/business/src/{index.ts,tag/service.ts}`.
- Business tests: `packages/business/__tests__/{attention-queue.service.test.ts,chat-settings.service.test.ts,conversation-assignment-transitions.test.ts,conversation-human-attention-waiting.test.ts,conversation-type.service.test.ts,inactivity-marker.service.test.ts,tag-service-bulk-attach.test.ts}`.
- Database schema and relations: `packages/database/src/partials/{attention-queue.ts,conversation-type.ts,inactivity-marker.ts,index.ts}`, `packages/database/src/relations/{attention-queue.ts,chat-settings.ts,conversation-type.ts,inactivity-marker.ts,index.ts}`, `packages/database/src/schema/{attention-queue.ts,chat-settings.ts,conversation.ts,conversation-type.ts,inactivity-marker.ts,inbox-team.ts,index.ts,tag.ts}`, `packages/database/src/types.ts`.
- Migrations: `packages/database/drizzle/20261126230542_attention_queue_configuration/`, `20261126232200_human_attention_waiting/`, `20261127031746_chat_settings_conversation_types_inactivity_markers/`, `20261127151349_preserve_human_attention_queue_team/`.
- Utilities: `packages/utils/package.json`, `packages/utils/src/inactivity-marker.ts`, `packages/utils/src/__tests__/inactivity-marker.test.ts`.
- Documentation and SDD: `docs/context/feature/chat-configuration.md`, `spec/feature/15917/{spec.md,plan.md,task.md,context.md}`.

## Tests Run

- `pnpm lint`: passed; four warnings report the size of generated Drizzle snapshots.
- Type checks for builder, business (with increased Node heap), and database: passed. Worker and utils type checks were also completed earlier in this iteration.
- Builder full suite: 435 files, 2920 tests passed.
- Business focused assignment/human-attention tests: passed (30 assignment-transition tests; 33 tests across the assignment and human-attention files in the earlier focused run).
- Focused builder query, conversation-row, timeout and marker tests: passed.
- `drizzle-kit check`: passed after migration generation.
- Focused coverage for `attention-timeout.ts`, `draft.ts` and `waiting-marker.ts`: 96.29% statements, 92.53% branches, 100% functions.
- Full builder coverage was attempted and failed the configured global 80% threshold: 27.62% lines, 19.72% functions, 27.77% branches and 27.54% statements across all included builder source. No threshold was disabled.
- `git diff --check`: passed.

## Deviations from Plan

- The ticket describes running a next intention on timeout. Per the product clarification, timeouts instead show a persistent row warning and do not execute an intention or generate a separate push notification.
- Import controls remain disabled until a TSV template/contract is defined. Other undefined runtime contracts (capacity, skill checks, automatic tag application and segment evaluation) remain unimplemented and are documented.
- No migration was applied. Browser-based visual and keyboard review remains pending.

## Subagents Executed

- None.

## Next Steps / Blockers

- Apply the four generated migrations only after authorization for the intended database environment.
- Complete browser-based visual and keyboard review against Figma when the design is accessible and a local browser session is authorized.
- Resolve the documented queue-capacity, skill, tagging, segment and import contracts before expanding runtime behavior.
- The builder-wide coverage aggregate remains below the repository threshold; the newly added timeout and marker helper modules meet the focused threshold.

## How to Test

- Run `pnpm lint`.
- Run `pnpm --filter builder check-types`, `NODE_OPTIONS=--max-old-space-size=8192 pnpm --filter @chatbotx.io/business check-types`, and `pnpm --filter @chatbotx.io/database check-types`.
- Run `pnpm --filter builder test` for the full builder suite.
- Run the focused timeout/marker coverage command with `--coverage.include` restricted to `attention-timeout.ts`, `draft.ts` and `waiting-marker.ts`.
- Run `pnpm --filter @chatbotx.io/database exec drizzle-kit check` to validate the migration chain. Do not apply migrations without environment-specific authorization.

## Follow-up iteration: national holidays

Added the client-requested national holiday prefill as an additional requirement on Redmine #15917. Creating a schedule now stores the country's national public holidays for the current year according to the workspace timezone. The existing editor remains the way to remove suggested dates or add custom dates. Unknown/unsupported countries keep the manual workflow; existing schedules are not backfilled and are not refreshed annually. Regional holidays and file imports remain out of scope.

The implementation uses `date-holidays@3.39.2`, which supports the repository's Node 24 baseline. Its holiday data attribution (CC BY-SA 4.0) is documented in `THIRD_PARTY_NOTICES.md`. No schema change or migration was required.

### Follow-up verification

- `pnpm lint`: passed with the five existing generated Drizzle snapshot size warnings.
- `NODE_OPTIONS=--max-old-space-size=8192 pnpm --filter @chatbotx.io/business check-types`: passed. The default 2 GB heap attempt ran out of memory.
- `pnpm --filter @chatbotx.io/business test`: 161 files and 1828 tests passed.
- Focused coverage for `national-holidays.ts`: 90.9% statements/lines, 100% branches/functions.
- Full business-package coverage: 62.32% lines, 57.19% functions, 62.16% statements and 58.63% branches, below the repository's 80% global threshold due to the package-wide baseline. No coverage threshold was skipped.
- No database migration was generated or applied.
