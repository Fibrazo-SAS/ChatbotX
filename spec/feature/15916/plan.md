# Plan: Collapsible conversation panels

## Approach
1. Keep the existing icon-only sidebar and position its toggle at the top as shown in the supplied image. Scope its initialization and persistence to the inbox: on a full load of the inbox, start expanded regardless of the old cookie, and do not persist collapse changes made there. Preserve the existing cookie behavior on other workspace screens. Handle client-side navigation deliberately so switching routes does not accidentally overwrite the other screens' preference.
2. Add local, initially expanded contact-panel state to the conversation layout. The expanded panel retains the current contact content and a collapse control on its edge. When collapsed, show a 56 px rail with an expand control, the active contact's initials and a vertical localized label. Use a neutral fallback when no contact is selected.
3. Adapt the resizable layout so the conversation list remains visible and the chat receives the freed width instead of enlarging the list. Preserve the existing resizing behavior where possible; do not unmount contact data unnecessarily or introduce stale contact information when the selection changes.
4. Use the project's button, avatar, icon and translation patterns. Add accessible control names, focus behavior and RTL-compatible directional styling. Keep comments concise and remove ticket references found in comments in changed files.
5. Cover both toggles, all combinations, fresh load versus the stored sidebar preference, contact changes and empty state. Check long messages and controls visually at practical widths.

## Files Affected
- `apps/builder/src/features/chat/chat-layout.tsx`: contact panel state, edge control, rail and layout behavior.
- `apps/builder/src/app/space/[workspaceId]/layout.tsx`: integrate route-aware sidebar initialization as needed.
- `apps/builder/src/components/`: a small route-aware sidebar provider or equivalent client component if needed to isolate inbox behavior.
- `packages/ui/src/components/ui/sidebar.tsx`: if needed, expose an opt-out for cookie writes without changing the default behavior used by other screens.
- `apps/builder/messages/`: localized contact-panel label and accessible controls where existing keys are insufficient, including Spanish and the project's other supported locales.
- `apps/builder/__tests__/`: focused tests for the conversation layout and inbox sidebar initialization. Add shared UI tests only if the sidebar primitive changes.
- `spec/feature/15916/task.md`, `spec/feature/15916/context.md` and `docs/context/inbox/collapsible-panels.md`: tasks and iteration closure under the repository workflow.

No new dependencies, API, database or migration are planned.

## Risk Assessment
**Medium**: the sidebar provider is shared by workspace and management screens, while the chat uses resizable percentage-based panels. The change must preserve non-inbox cookie behavior, avoid layout regressions, and not disrupt contact refreshes or selection. The user supplied an image of both panels collapsed; use it as the visual reference for that state. Validate the other states against the ticket and Figma when access permits.

## Verification
- Review relevant local Next.js documentation and current guidance for the resizable-panel API before implementation.
- Consult modern web guidance for accessible disclosure controls and responsive panel layout before coding; its package runner may write a cache or download the package and requires separate command approval.
- Run targeted component tests, then the repository quality gate: `pnpm lint`, builder and any touched shared package type checks, relevant Vitest suites and coverage. Commands and any dev server require approval before execution.
- Manually verify all four combinations, refresh, navigating to and from the inbox, no selected contact, contact changes, message controls and practical viewport sizes.

## Open Questions & Approval Status
- No functional questions are blocking the plan. Mobile behavior must retain the existing navigation sheet unless a separate requirement is agreed.
- Specification: approved by the user.
- Implementation plan: **pending approval**.

## Approval Gate
Creating the task checklist and implementing this plan require explicit approval. Testing commands, service startup, commits and production actions require their own approval.
