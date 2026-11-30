# Specification: Chat configuration, queues, conversation types and markers

## Ticket

- **URL**: https://redmine.fibrazo.com.co/issues/15917
- **Tracker**: Feature
- **Priority**: Normal
- **Status of this specification**: Approved by the user; open questions remain for planning
- **Goal**: Provide a single chat configuration page and group the existing settings and business-hours navigation entries.

## Sources

- The Redmine ticket is the source for the requirements and acceptance criteria.
- Design: [Figma, “04 · Administrador”, “2 · Configuración de chat”](https://www.figma.com/design/YkSeUiRk5ZobmfgG90EP31/Chatbotx?node-id=542-898). Detailed Figma inspection was unavailable because of the MCP access limit.
- Product reference named in the ticket: [Botmaker configuration](https://go.botmaker.com/#/configuration). Access and behavior have not been verified.
- User-provided reference prototypes:
  - `/home/fede/Descargas/configuraci_n_chat_fibrazo.tsx`: main page, queue and conversation-type dialogs, and marker selector.
  - `/home/fede/Descargas/configuraci_n_chat_fibrazo (1).tsx`: country, validation and sidebar examples.

The prototypes use sample data and local React state. They illustrate layout and interaction; they are not an authoritative source for production data, default values, persistence or business rules. The ticket takes precedence when its wording differs from a prototype. The prototypes' capture-state switchers and old-menu view are not product requirements.

## Problem

The ticket requests a single administrative page for chat configuration, with queues first and chat settings below them. It also moves “Ajustes” and “Horarios de atención” into an expandable “Configuración” sidebar group. Configuration controls must represent actual workspace data and behavior, rather than a standalone visual mockup.

The existing sidebar is implemented in `apps/builder/src/components/app-sidebar.tsx`; business-hours navigation points to the existing workspace route. The current settings routes are under `apps/builder/src/app/space/[workspaceId]/(settings)/settings/`. The relationship between the requested queue, type, country and marker concepts and existing domain models still needs to be established during planning.

## Scope and acceptance criteria

### Page and navigation

- [ ] Keep the general settings navigation, with “Configuración Chat” active. Do not show separate “Colas de atención” and “Chat” tabs inside the page.
- [ ] Show the following sections in order: queues; prioritize agents with fewer queues; conversation types; direct assignment; unattended-time explanation; inactivity markers; time-format explanation; mark-as-read-on-reply; discard/save bar.
- [ ] Place an expandable “Configuración” group after “Variables globales”, with a gear icon and expand/collapse control.
- [ ] Move “Ajustes” and “Horarios de atención” into that group, preserving their existing navigation and permissions. Remove their standalone sidebar entries.
- [ ] Show the descriptions “Configurar opciones generales del proyecto.” and “Definir cuándo atiende tu equipo.” The group is expanded when “Ajustes” is active and can be expanded or collapsed.
- [ ] Preserve the application's supported locales, responsive behavior and collapsed-sidebar navigation.

### Queues

- [ ] Show a searchable queue table with queue ID, queue name, allowed transfer queues, automatic tag, skill level, user timeout in seconds, agent timeout in seconds, slots, average session time and session time limit in minutes. Each row has edit and delete actions.
- [ ] Show the filtered queue count, “Importar colas” and “Nueva cola”. Show the displayed/total count and working previous/next pagination when applicable.
- [ ] “Nueva cola” opens “Crear cola” with queue ID and agent-visible name. The ID is unique and cannot be changed after creation.
- [ ] Include “Usar valores por defecto”; while checked, slots, average session time, user timeout, agent timeout and skill level are disabled. Show the help text for all five fields:
  - Slots: simultaneous conversations per agent.
  - Average session time: used to estimate user wait.
  - User and agent timeouts: the next intention runs after the specified time since that party's last message.
  - Skill level: transfers are limited to queues with an equal or higher level.
- [ ] Persist the optional session time limit separately from average session time. It is configurable but is not enforced at runtime until its operational semantics are defined.
- [ ] Include an automatic-tag selector initialized to “Sin etiqueta” and the help text explaining that the tag is assigned to conversations entering the queue.
- [ ] Offer exactly one transfer mode: all queues, no other queues, or specific queues. Show the multiple-selection “Colas permitidas” control and its help text only for the specific-queues mode.
- [ ] Allow cancellation, creation, editing and deletion through the appropriate controls; the edit dialog retains the original ID.
- [ ] Block deletion of a team while a queue is linked to it, with a message explaining that the queue must be resolved first.
- [ ] Deleting a queue configuration does not delete its linked team or conversations. Removing a queue from another queue's permitted destinations must never silently change its transfer rule to allow all queues.

#### Project addition: bot-only conversations and human queues

This distinction was added during the review with Federico because the ticket does not explicitly address conversations handled entirely by a bot. Its purpose is to prevent bot-only conversations from being counted as people waiting for an agent.

- [ ] A conversation handled by the bot without a request for human attention does not enter a human-attention queue solely because it has no assigned agent or team.
- [ ] When human attention is requested without a specific team, the conversation enters the general human-attention queue. When a team is specified, it enters that team's queue.
- [ ] When an agent takes a waiting conversation, it is assigned to that agent and is no longer waiting in the queue. A bot-only conversation may finish without ever entering a human queue.
- [ ] Preserve existing conversations and visibility; do not bulk-reassign existing records or infer human-attention requests merely from missing assignments.
- [ ] Identify an explicit, reliable signal for a human-attention request before implementation. The existing bot-enabled state and agent/team assignment are separate; neither lack of assignment nor `botEnabled` alone establishes that a person is waiting.

#### Project clarification: queue timeout warning

- [ ] Use the reference values of 120 seconds for the last customer message and 300 seconds for the last advisor message when queue values are unset; explicit queue values override them and zero disables that direction.
- [ ] When the applicable threshold is reached, show a persistent warning on the conversation row until the next message. It is visible to the assigned advisor, or to the queue's advisors while the conversation remains unassigned.
- [ ] Do not execute an intention or send a separate push notification on timeout. Bot, system and API messages do not start an advisor timeout cycle.

### Conversation types

- [ ] Show a searchable table with ID, name, restricted queues as tags, condition, and edit/delete actions. Show the filtered count, “Eliminar tipos”, “Importar tipos”, “Nuevo tipo”, displayed/total count and previous/next pagination.
- [ ] “Nuevo tipo” opens “Crear tipo” with ID, display name, a persisted segment selection initialized to “Ninguna”, and queue multiselect initialized to “Todas las colas”. Segment selection is metadata only; it does not evaluate conditions, filter conversations or affect assignment.
- [ ] The queue selector lists the existing queues and allows selected queues to be added and removed individually.
- [ ] “Editar tipo” uses the same fields populated with the selected type and disables ID editing.
- [ ] Allow cancellation, saving and deletion using the corresponding controls.

### Behavior switches

- [ ] Provide independently operable switches for “Priorizar agentes con menos colas”, “Asignación directa al agente que respondió el mensaje”, and “Marcar conversación como leída solo cuando el agente responde”, with the help text specified in the ticket.
- [ ] Persist the switches and apply their configured behavior to the actual assignment and read flows. Existing behavior must remain safe for workspaces without saved settings.
- [x] Scope decision (confirmed during review): the three switches are workspace-wide. Only inactivity markers and their times are stored per country.

### Inactivity markers

- [ ] Show the four-step explanation in the ticket: when unattended time starts, what it measures, when it resets, and how the conversation-card colors change.
- [ ] Provide “Configurar marcador” with the four ticket options: no marker, user inactivity, agent inactivity, and user or agent inactivity.
- [ ] Provide a country selector; selecting a country loads its own marker values and updates the timeline and displayed values.
- [ ] Show gray, green, yellow and red timeline ranges and editable second values, each with a conversation-card preview.
- [ ] Display the ticket's note that gray is proposed, pending approval, and is not part of the current configuration. Do not assume that the gray marker is approved for live conversation behavior.
- [ ] If red is less than or equal to yellow, highlight the red row and show its inline error, show the alert above the action bar, replace the bar text with the correction instruction, and disable “Guardar cambios”. Clear these errors when the values become valid.
- [ ] Validate the red/yellow constraint on the server as well as in the interface; invalid data must not be persisted.
- [ ] Display the four time-format examples `0:09`, `12:04`, `1:05:20` and `7 d 03:12:08` with the meanings stated in the ticket.
- [ ] “Descartar” restores the applicable saved values, and “Guardar cambios” persists the applicable changes. Country-specific changes must not overwrite another country's settings.
- [ ] For approved marker behavior, use the configured marker and thresholds in conversation cards; verify the calculation and boundary conditions against the agreed rules.

### Integration and safety

- [ ] Load real data for the current workspace. Keep records, selection options and mutations isolated by workspace, and enforce authorization on the server.
- [ ] Do not hardcode the prototypes' queues, users, countries, segments, tags or country presets as production records.
- [ ] Preserve existing records and existing behavior unless the approved specification explicitly changes them.
- [ ] User-facing labels, validation, errors and empty states use the project's translation system.
- [ ] Import, bulk-delete and pagination controls must not present a successful action if no corresponding operation took place. Their exact contracts are open questions below.

### Scope addition: national holidays in business hours

This is an additional feature agreed during client review; it is not part of the original business-hours navigation requirement.

- [x] When creating a business-hours schedule, prefill the schedule's holidays with the national public holidays for the workspace's configured `targetCountry`.
- [x] Use the workspace timezone to determine the current local calendar year and interpret holiday dates.
- [x] Keep the resulting dates editable through the existing manual holiday controls. Preserve the existing manual behavior when the workspace country is unknown or unsupported.
- [x] Include national holidays only. Regional/provincial holidays and file import are out of scope.
- [x] Do not retroactively change existing schedules or add automatic yearly updates to already-created schedules.
- [x] Use a country-calendar source that supports the configured country; if it has no national public-holiday data, schedule creation must still succeed with an empty holiday list.

## Open questions and decisions needed

1. **Gray marker**: Resolved: keep gray as configuration/preview only; do not apply a gray color to live cards.
2. **Country ownership and defaults**: What is the authoritative country list, how is a conversation associated with a country, and what defaults apply when a country has no saved configuration? Prototype values are examples, not confirmed defaults.
3. **Save scope**: Resolved: the three switches are workspace-wide; only markers and their times are country-specific. Unsaved marker edits are kept per country when switching countries.
4. **Timeline boundaries**: Resolved for display: gray is `0:00` through one second before its threshold; green starts at the gray threshold and ends one second before yellow; yellow starts at yellow and ends one second before red; red starts inclusively at red. Gray remains a proposal and is not applied as a live color.
5. **Queue runtime semantics**: Capacity, skill levels, transfer restrictions and tagging remain outside runtime scope. Timeout values and effects are clarified above; no intention is executed.
6. **Types and segments**: Conversation types have no runtime assignment/evaluation. Segment values may be stored as configuration metadata, but no segment entity or evaluation contract exists; do not infer runtime effects.
7. **Imports and bulk deletion**: What formats, selection rules, validation, failure handling and confirmation behavior are expected? The ticket names the controls but does not define their contracts.
8. **Deletion and IDs**: What happens to dependent conversation-type configuration when a queue or type is deleted? What is the intended uniqueness scope for their IDs? Team and queue deletion protections were agreed during review and are listed above.
9. **Prioritization**: What exactly counts as a lower service demand or fewer queues for an agent, and how are ties resolved?

Remaining questions must be resolved or explicitly scoped in the plan before the affected behavior is implemented. They are not approvals to introduce guessed business rules.

## Skills and rules

- `builder-ui-i18n`, `feature-scaffold` and `modern-web-guidance` for the builder UI.
- `business-data-access` for services and repositories; `drizzle-database` if schema or migrations are needed.
- `orpc-api` if an oRPC surface is needed; `worker-development` and `reliability-concurrency` if assignment or timeout processing requires concurrent background work.
- `security-review` for workspace authorization and data isolation; `testing-workflow` and `turborepo-workflow` for verification.
- Follow `.agents/rules/data-access.md`, `.agents/rules/no-dynamic-import.md` and the project i18n and Git rules.

## Do and do not

- Reuse existing application components, access checks, services and domain entities where they fit.
- Preserve workspace isolation, permissions, deletion-grace restrictions and existing sidebar destinations.
- Use services or repositories for database access; do not import `db` directly in `apps/` or `integrations/`.
- Do not treat prototype values, visual mock state or the prototype's “saved” notification as persistence.
- Do not run migrations against persistent data without explicit approval for the operation and target.
- Do not implement or commit as part of this specification phase. A separate plan requires approval before coding.

## Settings and flags

Timeout reference values are 120/300 seconds as clarified above. Other defaults remain unspecified and must be established in the plan and reviewed against existing workspace and country settings.

## Verification

- Cover workspace isolation, authorization, queue and type lifecycle, ID immutability, transfer options and server-side validation.
- Cover marker thresholds, boundary values, save/discard, switching countries and the three switches in the affected runtime flows.
- Cover sidebar expansion, navigation, permissions and the specified dialog states.
- Run targeted tests and type checks for affected workspaces, followed by the applicable project lint and test gates. Use only verified isolated test data.
- Inspect the page and dialog states visually against the available references, including narrow viewports and keyboard interaction.

## Documentation to update at iteration close

- `docs/context/feature/chat-configuration.md`: behavior, settings, country scope, marker rules and operational limitations.
- Update other affected domain documentation if the approved implementation changes an existing assignment, conversation or tenancy contract.
