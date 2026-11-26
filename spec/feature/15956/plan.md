# Plan: Identify the client in the chat (#15956)

Status: Approved by the user ("Perfecto empieza") after the in-chat proposal.

## Approach

### R5/R2 enabler — reserve only after a found lookup

`confirmSysbrazoClientByDocumentAuthenticatedAPI` currently calls `reserveIdentification` before the upstream lookup. `reserveIdentification` rotates the identification intent and **deletes** the conversation client context, so a not-found (or a thrown upstream error) removes the client the advisor was viewing.

Move the reservation to after the lookup is found and validated:

1. Validate the input (unchanged).
2. Look up by Gaiia ID or document (unchanged, including identity consistency checks).
3. `if (!lookup.found) return lookup` (unchanged) — now without touching the context.
4. `reserveIdentification` (new position).
5. Ticket snapshot and `completeIdentification` (unchanged).

The worker flow that also uses `reserveIdentification` is untouched.

### Panel

`sysbrazo-panel.tsx`:

- Extract the lookup form into a local `IdentificationForm` reused by both states.
- Unidentified state: centered **Cliente sin identificar** header + `PanelSection` **Identificar cliente** (open by default) with the design copy.
- Identified state: `PanelSection` **Consultar otro cliente** (collapsed by default) above the client card, with the prompt "¿No es este cliente?…".
- Replace the generic not-found card with a field-level error. Document-not-found marks the document-number input (`aria-invalid`, destructive border, message below). Gaiia-not-found marks the Gaiia input with the existing generic message. In the switch flow, append "Se mantiene {name}.".
- Remove the `manualLookup` result override so a failed lookup can never hide the current client.
- Add the Gaiia ID chip to `SysbrazoClientHeader`, reusing `sysbrazoPanel.identity.gaiiaId`.

### i18n

Add to the four locales:

- `identify.other.title`
- `identify.other.description`
- `identify.notFoundDocument`
- `identify.notFoundCurrent`

Update `identify.description` to the approved copy and remove the now-unused `identify.notFoundTitle`. Keep `identify.notFoundDescription` for a Gaiia-only miss.

### Tests

- `apps/builder/__tests__/sysbrazo-confirm-identity-api.test.ts`: missing lookups no longer reserve or complete; a found lookup reserves after the upstream call and before completion; rejected identities do not reserve.
- `apps/builder/__tests__/sysbrazo-identification-panel.test.tsx`: update the not-found assertions and add cases for the collapsed section, expand, failed switch keeping the card, successful switch replacing it, and per-field error marking.

### Docs

Update `docs/context/feature/contact-sysbrazo-panel.md` to describe reserve-after-found and the preserved identity on a failed switch.

## Files affected

| File | Change |
| --- | --- |
| `apps/builder/src/features/contacts/api/private.ts` | Reserve after a found lookup; update the comment. |
| `apps/builder/src/features/contacts/sysbrazo-panel/sysbrazo-panel.tsx` | New header, reusable form, other-client section, field errors, Gaiia chip, remove manual-lookup override. |
| `apps/builder/messages/{en,es,pt-BR,pt-PT}.json` | New/updated `identify` keys. |
| `apps/builder/__tests__/sysbrazo-confirm-identity-api.test.ts` | Reservation-order expectations. |
| `apps/builder/__tests__/sysbrazo-identification-panel.test.tsx` | Updated and new panel cases. |
| `docs/context/feature/contact-sysbrazo-panel.md` | Identity lifecycle documentation. |
| `spec/feature/15956/*` | SDD artifacts. |

## Risks

- **Medium:** moving the reservation changes identity lifecycle semantics. Mitigation: the intent-version check in `completeIdentification` still rejects stale completions; tests assert no reservation on a miss.
- **Low:** field-level errors could leave stale messages. Cleared on field change, section toggle, contact change, and successful load.
- **Low:** copy added for the Gaiia-miss case reuses existing generic text, so no new untranslated behavior.

## Verification

```bash
pnpm --filter builder check-types
pnpm --filter builder test -- __tests__/sysbrazo-identification-panel.test.tsx __tests__/sysbrazo-confirm-identity-api.test.ts
pnpm --filter builder i18n:check
pnpm lint
```

No migrations, seeds, service starts, or Git mutations.
