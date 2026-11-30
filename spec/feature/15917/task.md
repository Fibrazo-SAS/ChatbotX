# Tasks: Chat configuration, queues, conversation types and markers

Reference: `spec.md`, `plan.md` and `docs/context/feature/chat-configuration.md`. The user approved local implementation and verification. Migrations are written but not applied.

- [x] **Owner: parent** — Trace bot-to-human handoff and define a reliable waiting state without changing existing conversation visibility. Explicit handoff sets `humanAttentionWaiting`; generic bot pauses and bot-only conversations do not.
- [x] **Owner: feature-integration** — Group settings and business hours in the sidebar while preserving permissions, active navigation and deletion-grace behavior. Automated tests pass; browser-based visual review remains pending.
- [x] **Owner: database-schema** — Workspace-scoped persistence for specific queues linked to inbox teams, General waiting, conversation types, chat switches and country markers. Migrations generated and `drizzle-kit check` passes; not applied.
- [x] **Owner: feature-integration** — Settings page with queue and type dialogs, country marker configuration, workspace switches, real data and translations.
- [x] **Owner: parent** — Connect assignment, transfer, reading, bot handoff, marker behavior and advisory queue timeouts to real flows, preserving concurrent transition checks. Queue capacity/skill checks and tag application remain stored but not enforced (documented limitation).
- [x] **Owner: parent** — Complete full-suite verification, lint and type checks. Browser visual/keyboard review remains pending.
- [x] **Owner: parent** — Record implementation results and unresolved issues in `docs/context/feature/chat-configuration.md`.
- [x] **Owner: database-schema** — Add independent persistence for queue session time limit and conversation-type segment selection; leave session enforcement and segment evaluation out of runtime scope. Generate and review migration; do not apply it.
- [x] **Owner: feature-integration** — Align queue, type and inactivity-marker sections with the supplied references while retaining workspace data, translations, disabled imports and existing behavior.
- [x] **Owner: parent** — Add national public holidays for the workspace country and local year when creating a business-hours schedule; preserve manual editing and leave existing schedules unchanged.
- [x] **Owner: parent** — Add focused tests for national holiday dates, workspace-timezone year selection, unsupported-country fallback and preservation of explicit holiday dates.
