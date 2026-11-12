# Specification: Conversation Inbox Channel, Assignee, and Filters

## Ticket

- **URL**: https://redmine.fibrazo.com.co/issues/15860
- **Tracker**: Feature
- **Priority**: High by requester; Redmine currently records Normal
- **Goal**: Rework the conversation inbox sidebar so agents can scan channel, assignee, conversation age, and message count, then narrow the list with the filters and visual states from the ticket and supplied React/shadcn/Tailwind reference.

## Problem

The current inbox list in `apps/builder/src/features/conversations/` has a compact row, a bot-category selector, keyword search, new-contact action, and a general filter popover. It does not render the requested channel and assignee pills, conversation age, message count, result summary, direct filter counts, applied-filter chips, or the specified nested filter menus.

`listConversations` already returns the contact, contact inboxes, assignee, inbox team, and latest message. It currently returns no message total and accepts only one channel and one assignee filter. Conversation messages are sharded, so the message total must use the message repository boundary; a builder query must not query message tables directly.

The supplied React reference is the visual and interaction reference for the Redmine screenshots. It supplies mock data only. The ticket's written requirements take precedence where the two differ.

The work is limited to the existing left panel of `ChatLayout`. The reference width represents that panel's compact layout; it must not turn the full three-panel inbox into a standalone 390px page.

## Acceptance Criteria

### Conversation rows

- [ ] Every row shows the contact avatar, contact name, one-line ellipsized latest-message preview, channel, assignee, time since the conversation was created, and the total message count.
- [ ] The channel icon is overlaid on the avatar and the channel is also rendered as a labeled pill. WhatsApp, Portal, and Telegram are visually distinguishable as shown in the reference. Existing supported channels outside those examples retain their existing icon and remain usable.
- [ ] A user assignment is rendered as a neutral pill with the abbreviated agent name. An unassigned conversation renders the amber “Sin asignar” pill.
- [ ] Inbox-team assignments remain visible and must not be converted to an unassigned state. Their final pill label and inclusion in “Por agente” require a product decision before implementation.
- [ ] The age is calculated from `Conversation.createdAt` and is localized in minutes, hours, days, or months. It is not based on `lastActivityAt` or the latest message timestamp.
- [ ] The message count represents messages belonging to that conversation, including messages in historical shards.
- [ ] An unread row has a bold contact name and a green dot beside the age. A read row has neither unread treatment.
- [ ] The selected conversation has the light-green row background from the reference.
- [ ] Clicking a row preserves the existing conversation selection, URL update, read-on-open behavior, realtime updates, and cursor-based loading.

### Toolbar and summary

- [ ] The existing top selector remains the first control and uses the “Todas” presentation from the reference without removing its current bot-category behavior.
- [ ] Search, new conversation/contact, and filter controls retain their current actions and use the compact styling, spacing, and icon-button treatment from the reference.
- [ ] The summary shows the total number of available conversations when no ticket filter is active.
- [ ] When unassigned conversations exist and no ticket filter is active, the summary displays the amber “n sin asignar” chip. Selecting it activates the unassigned filter.
- [ ] When filters are active, the summary reads “n de total conversaciones”. Both values reflect the same authorized workspace-scoped result set.

### Filter menu and state

- [ ] The filter button opens a menu whose main level contains exactly six options in this order: Sin leer, Mías, Sin asignar, Por canal, Por agente, and Por fecha de ingreso.
- [ ] Sin leer, Mías, and Sin asignar are direct toggles with live counts. “Mías” is scoped to the authenticated workspace member.
- [ ] Por canal supports multiple selected channels. Each option has a checkbox, channel icon, and live count.
- [ ] Por agente has an agent search input and a single selection. Selecting another agent replaces the prior agent selection.
- [ ] Por fecha de ingreso has single-selection options for Hoy, Ayer, Últimos 7 días, Últimos 30 días, and Rango personalizado. A custom range opens a real localized date-range control and filters inclusively by `Conversation.createdAt`.
- [ ] Channel and agent/date submenus have the back affordance, hierarchy, check/radio states, spacing, palette, and counts in the supplied reference.
- [ ] All selected criteria are combined with AND semantics. Multiple selected channels form the channel criterion's OR set. A contradictory combination may return zero results.
- [ ] Counts shown in the menu and summary are calculated from authorized conversation data, not hardcoded mock values. The counting semantics for an option while other filters are selected must be consistent with the result set shown after applying it.
- [ ] The filter button turns green while open or when a filter is active and displays the active-filter count badge.
- [ ] Each applied criterion renders a removable green chip below the summary. Removing one chip updates only that criterion. “Limpiar” clears all ticket filters and restores the unfiltered list.
- [ ] Multi-channel selections render one removable chip per channel. The active-filter badge semantics must match the rendered chips.

### Existing behavior, accessibility, and localization

- [ ] The feature preserves workspace authorization, email/phone visibility rules in keyword search, archived/blocked behavior, cursor pagination, and existing conversation actions.
- [ ] The new controls have accessible names, keyboard-operable checkbox/radio behavior, and logical-direction Tailwind classes so submenu navigation works in RTL locales.
- [ ] All new user-visible strings use `useTranslations()` and are added to every locale file currently maintained by the builder.
- [ ] The implementation uses project UI primitives from `@chatbotx.io/ui` and mirrors the supplied reference without copying its mock types, static counts, hardcoded people, or fake conversation data.

## Skills & Rules

Load these skills before implementation:

- chatbotx-basecode
- builder-ui-i18n
- business-data-access
- contact-filter
- testing-workflow
- turborepo-workflow

Rules and invariants:

- Use the service or repository layer for all reads and writes. Do not add direct `db` imports or direct schema queries in `apps/builder`.
- Keep every query and aggregate scoped to the authorized workspace. Do not expose contact email or phone data to members without the existing permission.
- Messages are sharded. A message-count implementation must preserve shard routing and avoid per-row full-history scans.
- Do not create a `ChannelType`. Map the existing channel values and update all channel metadata exhaustively.
- Use logical Tailwind direction utilities and flip directional submenu chevrons in RTL.
- Do not remove existing general contact-filter capability, assignment-team behavior, or conversation actions unless a separate product decision approves it.
- Do not add a migration or modify schema without an inspected migration and separate approval to apply it.
- Do not add dependencies or unrelated refactors.

## Docs to Update

- `docs/context/feature/conversation-inbox-filters.md`

## Open Questions

- The ticket and reference call the web channel “Portal”; the existing channel enum and displayed label must be confirmed before changing channel names.
- Current conversations can be assigned to an inbox team as well as a user. The ticket describes only agents. Confirm how teams render and whether they appear in the agent filter.
- The present filter button exposes arbitrary contact conditions through `ContactFilterDialog`. The ticket requires exactly six main-menu entries. Confirm where that existing advanced filter remains accessible, if it remains in this release.
- The reference clears Mías when Sin asignar is selected and vice versa, while the written requirement says filters combine. This specification follows the written AND semantics; confirm whether the reference's mutual-exclusion behavior is intended.
- The message repository has no conversation-count API. The implementation plan must define a batched, shard-safe count operation and its pagination/performance limits before code is written.
