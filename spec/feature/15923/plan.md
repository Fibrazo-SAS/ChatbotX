# Plan: Contact panel — Estado ONU (#15923)

Status: Draft for approval. R2 is already implemented in the working tree; R1 is next; R3 is blocked on the authorization decision (Open decision 1 in `spec.md`).

## Approach

### R1 — Collapsible Contacto

Replace the `<section><h3>` wrapper in `contact-inbox-panel.tsx` with the same accordion primitives the other sections use:

```tsx
<Accordion className="w-full" defaultValue={[t("contacts.panelTitle")]}>
  <AccordionItem value={t("contacts.panelTitle")}>
    <AccordionTrigger className="rounded-none border-border border-b px-4 py-3 font-semibold text-card-foreground text-sm transition-all hover:no-underline">
      {t("contacts.panelTitle")}
    </AccordionTrigger>
    <AccordionContent className="px-4">
      <ContactDetail ... />
    </AccordionContent>
  </AccordionItem>
</Accordion>
```

Base UI `Accordion` defaults to multiple open panels; `defaultValue` keeps the section expanded on first render. `contact-detail.tsx` and its field editing are untouched.

Alternative rejected: appending `Contacto` to the existing `accordionModules` list. It would move the section below the native `Notas`, changing the visual order the client approved.

### R2 — Estado ONU (implemented)

- `sysbrazo-panel.tsx`: `OnuBlock` moved between `AutodiagnosticBlock` and `TicketsBlock`.
- `onu-block.tsx`: header pill (`primary` for UP, `destructive` for DOWN/LOS, muted for unknown), icon-only refresh with `aria-label`, three-column grid, power values in `text-primary`, no per-value pills, offline branch preserved.
- Messages: `es` title `Estado ONU`; new `stateUnknown` in the four locales.
- Test: `apps/builder/__tests__/sysbrazo-onu-block.test.tsx`.

### R3 — Autodiagnóstico run action

Investigation only until the decision is approved. Confirmed chain:

1. `autodiagnostic-block.tsx` requests `getSysbrazoAutodiagnosticCapabilityAuthenticatedAPI`.
2. `api/private.ts:1417` returns `canRunSysbrazoAutodiagnostic(workspaceId)`.
3. `permissions.ts:14` returns `permissions.runAutodiagnostic === true`; no `superAdmin`/owner bypass.
4. UI renders the run button only when `canRun === true`; both start endpoints enforce the same check.

Two candidate outcomes:

- **Option A (no code).** Grant `runAutodiagnostic` to the advisor in `/admin/users`. Document the operational step and close R3.
- **Option B (code, needs approval).** Align `canRunSysbrazoAutodiagnostic` with the sibling panel permissions (`superAdmin` implies the permission), update the `#15466` spec/plan text that forbids the bypass, and add tests: superAdmin allowed, plain member denied, explicit flag allowed, explicit absent denied. `canViewSysbrazoNotes` already uses `superAdmin || flag` and is the pattern to mirror.

No change to Sysbrazo, no migration, no seed.

## Files affected

| File | Change |
| --- | --- |
| `apps/builder/src/features/contacts/contact-inbox-panel.tsx` | `Contacto` becomes an accordion item (R1). |
| `apps/builder/src/features/contacts/sysbrazo-panel/sysbrazo-panel.tsx` | ONU position (R2, done). |
| `apps/builder/src/features/contacts/sysbrazo-panel/onu-block.tsx` | ONU layout (R2, done). |
| `apps/builder/messages/{en,es,pt-BR,pt-PT}.json` | ONU strings (R2, done). |
| `apps/builder/src/features/contacts/sysbrazo-panel/permissions.ts` | Only if Option B is approved. |
| `spec/feature/15466/{spec,plan}.md` | Only if Option B is approved (rule amendment). |
| `docs/context/feature/contact-sysbrazo-panel.md` | ONU section (done); add a line when R1/R3 close. |
| `apps/builder/__tests__/sysbrazo-onu-block.test.tsx` | New (done). |
| `apps/builder/__tests__/contact-inbox-panel.test.tsx` | Extend if the existing mock needs the accordion props. |

## Risk

- R1: low. Pure composition change in one panel; `ContactDetail` untouched. Watch the `AccordionTrigger` default `py-4` versus the section's `py-3` so headers stay visually aligned.
- R2: low; UI only. Shipped without contract or data changes.
- R3 Option A: none in code; an operational step that must be recorded.
- R3 Option B: medium. It changes an authorization boundary that `spec/feature/15466` deliberately closed. Requires explicit approval and a spec amendment; must keep the explicit `false` deny for non-admin members.

## Verification

```bash
pnpm --filter builder exec vitest run __tests__/contact-inbox-panel.test.tsx __tests__/sysbrazo-onu-block.test.tsx __tests__/sysbrazo-identification-panel.test.tsx
pnpm --filter builder exec ultracite check <touched files>
pnpm --filter builder check-types
pnpm --filter builder lint
```

Manual QA: open a conversation whose contact has an active Sysbrazo context; check section order (Autodiagnóstico → Estado ONU → Tickets), collapse/expand on `Contacto` and `Estado ONU`, and refresh behaviour.

## Approval gates

1. Approve R1 as described.
2. Choose Option A or B for R3 (optionally amend `#15466`).
3. Any change beyond these files returns for approval.

## R4 — Approved Servicios balance repair

Approved by the user on 2026-11-19 for both Sysbrazo and ChatbotX, including
necessary local tests. Risk: low; an existing optional response field is restored.

1. Sysbrazo: add `balance => $client->getInternetBalanceInfo()` to the shared
   `BotmakerClientProfileBuilder`. This covers document and Gaiia lookups using
   the same source as Estado de Cuenta. `country` joins the eager loads because
   the method reads the country time zone. Add no-DB regression tests.
2. ChatbotX: keep the existing query, schema and rendering code. Add
   `apps/builder/__tests__/sysbrazo-services-balance.test.tsx` to exercise the
   mocked upstream response through the real lookups, schema and Servicios UI.
   Changing the renderer is unnecessary if these checks pass.
3. Update the panel context documentation and record verification in
   `context.md`. Run lint, builder types, affected tests and scoped coverage
   without disabling the configured 80% threshold.

The tests must not connect to real databases or Sysbrazo endpoints. Live QA
requires a deployed Sysbrazo version containing the restored balance field and
an installation that actually has an expiration date. A missing database row
continues to mean no expiration data.
