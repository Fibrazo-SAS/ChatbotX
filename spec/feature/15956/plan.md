# Plan: Identify the client in the chat (#15956)

Status: Original scope, Argentina feedback, and manual document-country selection addenda implemented and verified.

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

### Argentina feedback addendum

- Resolve the contact country from the contact resource already loaded by `ContactInboxPanel`; use Argentina-specific document options only for ISO country `AR`, retaining current options otherwise.
- Add the agreed Argentina document type values (DNI, CUIT, CUIL, passport) to the panel and authenticated endpoint validation.
- Normalize Argentina document separators before lookup, retaining numeric validation for DNI/CUIT/CUIL and existing passport handling.
- Keep the existing numeric Gaiia ID contract unless source evidence shows Argentina needs a different format; add coverage that the Argentina path can use Gaiia ID through the same verified lookup.
- Do not address the separate no-CPE autodiagnostic finding in this slice.

### Manual country selection addendum

- Add a document-country selector with an automatic mode based on the contact country and manual Colombia/Argentina choices.
- Switching the country clears the selected document type and stale lookup/validation feedback; retain the entered number so the advisor can verify or reclassify it.
- Preserve the current options as the automatic fallback when country is unavailable or not Argentina.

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
| `apps/builder/src/features/contacts/contact-inbox-panel.tsx` | Pass contact country/phone context to the Sysbrazo panel. |
| `apps/builder/src/features/contacts/sysbrazo-panel/sysbrazo-panel.tsx` | Select document types by resolved contact country. |
| `apps/builder/src/features/contacts/api/private.ts` | Accept and validate Argentina document type values. |
| `apps/builder/src/features/contacts/sysbrazo-config.ts` | Normalize Argentina document separators. |
| `apps/builder/messages/{en,es,pt-BR,pt-PT}.json` | Add translated Argentina document type labels. |
| `apps/builder/__tests__/sysbrazo-identification-panel.test.tsx` | Cover country-specific document type options and Gaiia path. |
| `apps/builder/__tests__/sysbrazo-confirm-identity-api.test.ts` | Cover Argentina document type validation and lookup normalization. |
| `apps/builder/src/features/contacts/sysbrazo-panel/sysbrazo-panel.tsx` | Add automatic/manual document-country selection shared by both identification forms. |
| `apps/builder/messages/{en,es,pt-BR,pt-PT}.json` | Add translated country-selector copy. |
| `apps/builder/__tests__/sysbrazo-identification-panel.test.tsx` | Cover contact-country default, manual override, and available document types. |

## Risks

- **Medium:** moving the reservation changes identity lifecycle semantics. Mitigation: the intent-version check in `completeIdentification` still rejects stale completions; tests assert no reservation on a miss.
- **Low:** field-level errors could leave stale messages. Cleared on field change, section toggle, contact change, and successful load.
- **Low:** copy added for the Gaiia-miss case reuses existing generic text, so no new untranslated behavior.
- **Medium:** Argentina documents have distinct formats. Keep country-specific normalization narrow and test that Colombian/document behavior remains unchanged.

## Verification

```bash
pnpm --filter builder check-types
pnpm --filter builder test -- __tests__/sysbrazo-identification-panel.test.tsx __tests__/sysbrazo-confirm-identity-api.test.ts
pnpm --filter builder i18n:check
pnpm lint
```

No migrations, seeds, service starts, or Git mutations.
