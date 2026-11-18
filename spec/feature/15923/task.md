# Tasks: Contact panel — Estado ONU (#15923)

Status: R1 and R2 done in the working tree. R3 blocked on the authorization decision.

## Ordered checklist

- [x] **T0 — Recover the lost requirements. Owner: parent.** Reconstruct the five requirements removed from the ticket description using the journal diff and the 2026-11-18 comment with screenshots (`contacto-sin-expandir`, `estado-onu-actual`, `estado-onu-diseno`).
- [x] **T1 — Write the SDD. Owner: parent.** `spec.md`, `plan.md`, `task.md` under `spec/feature/15923/`.
- [x] **T2 — Implement Estado ONU redesign and position. Owner: feature-integration.** `plan.md` R2; CA-03–CA-08. `OnuBlock` moved between Autodiagnóstico and Tickets; header pill + icon refresh; three-column grid; power values in `primary`; offline branch preserved; four locales updated.
- [x] **T3 — Test Estado ONU. Owner: feature-integration.** `apps/builder/__tests__/sysbrazo-onu-block.test.tsx`: header pill once, refresh callback, three-column grid with `text-primary` power values, down state with tags and offline grid, no-data branch.
- [x] **T4 — Update the ONU context doc. Owner: parent.** `docs/context/feature/contact-sysbrazo-panel.md`, ONU/CPE section.
- [x] **T5 — Implement collapsible Contacto. Owner: feature-integration.** `plan.md` R1; CA-01–CA-02. Replace the `<section><h3>` wrapper with `AccordionItem` + `AccordionTrigger`, default expanded, reusing the existing accordion primitives.
- [x] **T6 — Extend the panel test. Owner: feature-integration.** `apps/builder/__tests__/contact-inbox-panel.test.tsx`: the accordion mock must accept `defaultValue`/`value`; assert the `Contacto` trigger renders and toggling hides the content.
- [ ] **T7 — Resolve the Autodiagnóstico authorization decision. Owner: parent.** `plan.md` R3, `spec.md` Open decision 1. Confirm whether the reported advisor is a workspace `superAdmin`/owner. Option A: operational grant, no code. Option B: `superAdmin` implies `runAutodiagnostic`, with a `#15466` spec amendment.
- [ ] **T8 — Implement the approved R3 option. Owner: feature-integration.** Only after T7. Keep the explicit deny for non-admin members; keep UI and server on the same helper; add permission tests.
- [ ] **T9 — Verify. Owner: parent.** `plan.md` Verification. Run targeted vitest, `ultracite check` on touched files, `check-types`, `lint`; keep the coverage threshold intact. R1/R2 verified (see below); repeat after R3.
- [ ] **T10 — Close the iteration. Owner: parent.** Write `spec/feature/15923/context.md`, update `docs/context/feature/contact-sysbrazo-panel.md`, report unverified gates honestly. Do not commit, push, or deploy without explicit approval.

## Verification log (R1 + R2)

| Gate | Command | Result |
| --- | --- | --- |
| Targeted tests | `pnpm --filter builder exec vitest run __tests__/contact-inbox-panel.test.tsx __tests__/sysbrazo-onu-block.test.tsx __tests__/sysbrazo-identification-panel.test.tsx` | 13/13 pass |
| Lint (touched files) | `pnpm --filter builder exec ultracite check src/features/contacts/contact-inbox-panel.tsx src/features/contacts/sysbrazo-panel/onu-block.tsx src/features/contacts/sysbrazo-panel/sysbrazo-panel.tsx __tests__/sysbrazo-onu-block.test.tsx __tests__/contact-inbox-panel.test.tsx` | clean |
| Types | `pnpm --filter builder check-types` | pass |
| i18n | `pnpm --filter builder lint` | no missing/invalid keys |
| Manual QA | pending — needs a running builder with an active Sysbrazo context | not verified |

Not run: full `pnpm test`, coverage, `pnpm check:circular`, `pnpm check:unused` (out of scope for a UI change; request approval if required).

## Completion criteria

- [ ] CA-01–CA-10 covered by tests or recorded manual QA.
- [ ] Section order and collapse behaviour match the client screenshots.
- [ ] Autodiagnóstico run availability agreed in writing and enforced consistently in UI and server.
- [ ] No unrelated working-tree changes touched (`upload`, `emoji`, `saved-replies` files belong to another session).
- [ ] Lint, touched-workspace type checks, and affected tests pass.
