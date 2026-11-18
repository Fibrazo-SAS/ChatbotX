# Specification: Contact panel — Estado ONU

## Ticket and review status

- Ticket: https://redmine.fibrazo.com.co/issues/15923
- Project: Sysbrazo. Tracker: Feature. Priority: Normal. Complexity: Medium.
- Version: 2026/11/10 – 2026/11/23.
- Status: Draft for user review. Items 1 and 3 are not implemented; item 2 is implemented in the working tree and pending review.
- Goal: the advisor sees the ONU status in the conversation contact panel, in the position and shape approved by the stakeholders, and the panel sections behave consistently.

## Feedback history

The description was edited on 2026-11-17 and lost five of its six original requirements. The first comment (2026-11-18, Juan Pablo Villamil) restates three items with screenshots:

1. The **Contacto** section must collapse like every other section (same chevron, same behavior).
2. **Estado ONU** must match the proposed design: title `Estado ONU`, `UP` pill, refresh icon and chevron on one line; three-column metric grid with the three power values in green.
3. **Autodiagnóstico** does not offer the run action for an advisor who has an assigned ONU and can see the ONU status. Only `Sin autodiagnósticos todavía` renders.

## Requirements

### R1 — Collapsible Contacto section

The native inbox contact panel (`ContactInboxPanel`) renders five sections; four collapse (Sysbrazo `Autodiagnóstico`, `Tickets`, `Notas`, `Multimedia y documentos`, plus `Cupones` from the accordion) and `Contacto` is a plain heading. `Contacto` must use the same chevron + collapse behavior, starting expanded.

Note: the screenshot shows the Sysbrazo panel `Contacto` block (which already collapses via `PanelSection`) above the native `Contacto` section. Only the native one lacks the chevron.

### R2 — Estado ONU redesign and position

- Section sits between `Autodiagnóstico` and `Tickets`, only when a confirmed client with data exists.
- State renders as a pill in the section header; `UP` in green.
- Header also carries an icon-only refresh that re-queries the ONU, and the standard chevron.
- Body is a three-column grid: RX Power (DN), RX Power (UP), TX Power (UP), Uptime, OLT, Puerto, Board, Equipos conectados.
- The three power values render in green.

### R3 — Autodiagnóstico run action availability

The run button is hidden for the reported advisor. Investigate why and align the authorization with the approved rule. This is an authorization decision, not a UI-only fix; see Open decisions.

## Confirmed repository evidence

| Location | Current behavior and consequence |
| --- | --- |
| `apps/builder/src/features/contacts/contact-inbox-panel.tsx` | Renders `Contacto` as `<section><h3>`; the other sections use `AccordionTrigger`. Changing `Contacto` to `AccordionItem` + `AccordionTrigger` (default expanded) is the minimum fix for R1. |
| `apps/builder/src/features/contacts/contact-detail.tsx` | Owns the `Contacto` content; unchanged by R1. |
| `apps/builder/src/features/contacts/sysbrazo-panel/panel-section.tsx` | Shared section grammar (title trigger + actions + chevron) used by all Sysbrazo sections including the `Contacto` block of that panel. |
| `apps/builder/src/features/contacts/sysbrazo-panel/sysbrazo-panel.tsx` | Previously rendered `OnuBlock` before `AutodiagnosticBlock`; moved between Autodiagnóstico and Tickets for R2. |
| `apps/builder/src/features/contacts/sysbrazo-panel/onu-block.tsx` | Rewritten for R2: header pill, icon-only refresh, three-column grid, power values in `text-primary`. |
| `apps/builder/src/features/contacts/sysbrazo-panel/permissions.ts::canRunSysbrazoAutodiagnostic` | Returns `permissions.runAutodiagnostic === true` with no `superAdmin`/owner/edition bypass. |
| `apps/builder/src/features/contacts/api/private.ts:763/807` | Start endpoints re-check the same helper; UI and server agree, so a missing flag removes the button and blocks the call. |
| `apps/builder/src/features/contacts/api/private.ts:1417` | Capability endpoint returns only the member flag after `requireContactPermissionScope`. |
| `spec/feature/15466/spec.md:95`, `plan.md:111` | Explicit approved rule: `runAutodiagnostic` is never implicitly granted by `superAdmin`, owner role, or edition normalization. R3 conflicts with that rule unless the rule is revised. |
| `apps/builder/src/features/users/permission-fields.ts`, `permissions-groups.tsx` | `runAutodiagnostic` is editable only through the platform-admin membership editor. |
| `packages/database/src/partials/workspace.ts:37` | `runAutodiagnostic` is optional in the membership JSON; absence means denied. |
| `apps/builder/messages/{en,es,pt-BR,pt-PT}.json` | ONU strings; `es` title changed to `Estado ONU`, `stateUnknown` added. |

## Acceptance criteria

- [ ] CA-01 `Contacto` (native panel) shows a chevron and collapses/expands with the same interaction and styling as `Cupones`.
- [ ] CA-02 `Contacto` starts expanded, matching current first-render content.
- [ ] CA-03 `Estado ONU` renders between `Autodiagnóstico` and `Tickets` only when a confirmed client with data exists.
- [ ] CA-04 State pill renders in the section header; `UP` uses the primary (green) tone; DOWN/LOS use the destructive tone.
- [ ] CA-05 Refresh is icon-only in the header, shows a spinning state while loading, and re-queries with `force`.
- [ ] CA-06 Body renders the eight metrics in a three-column grid; the three power values use the primary tone; no per-value OK/WARNING/CRITICAL pills.
- [ ] CA-07 With the ONU down, registration-state tags and the offline grid (OLT/Puerto/Board/Última caída) still render.
- [ ] CA-08 Section is collapsible via `PanelSection`, consistent with the rest of the panel.
- [ ] CA-09 The Autodiagnóstico run action availability matches the approved authorization rule and is enforced identically in UI and server.
- [ ] CA-10 i18n complete in en/es/pt-BR/pt-PT; no hardcoded strings.

## Do and Don't

- Do reuse `PanelSection` and the shared `Accordion` primitives; do not invent a second collapsible pattern.
- Do keep ONU data loading async and independent from identity/services.
- Don't copy mock colors (`slate-*`, `emerald-*`, hex) into the code; use tokens (`primary`, `muted`, `border`, `destructive`).
- Don't change the Sysbrazo `by-document` contract or the Krill endpoint.
- Don't weaken authorization in the UI only; UI and server must resolve the same rule.
- Don't touch unrelated working-tree changes (upload/emoji files are being modified outside this session).

## Skills and rules to load

- `.agents/skills/builder-ui-i18n` — UI strings and consistency.
- `.agents/skills/security-review` — R3 authorization change.
- `.agents/rules/data-access.md`, `.agents/rules/human-writing.md`.

## Docs to update

- `docs/context/feature/contact-sysbrazo-panel.md` (ONU/CPE section; done for R2).

## Open decisions

1. **R3 authorization rule.** Either (a) the reported advisor is not a workspace `superAdmin`/owner and the fix is operational (grant `runAutodiagnostic` in `/admin/users`, no code), or (b) the panel's operational permission should follow the same rule as its sibling panel permissions (`canViewSysbrazoNotes`, multimedia: `superAdmin` implies the flag). Option (b) contradicts `spec/feature/15466` and needs explicit approval plus a spec amendment there.
2. Whether the native `Notas` section (also a plain heading today) should get the same chevron; the feedback only named `Contacto`.
