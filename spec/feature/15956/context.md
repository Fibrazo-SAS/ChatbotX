# Context: Identify the client in the chat (#15956)

## Summary

Implemented the five behaviors in ticket #15956 over the existing Sysbrazo contact panel:

- Identification with document type + number or Gaiia ID was preserved; the help copy now matches the approved prototype.
- A missing document marks the **Número de documento** field (destructive border, `aria-invalid`, message below) and suggests checking the number/type or using Gaiia ID.
- With an identified client, a collapsed **Consultar otro cliente** section sits above the client card.
- Expanding it shows the "¿No es este cliente?…" prompt and the shared lookup form. A found client replaces the current one; a miss keeps the card and appends "Se mantiene {name}.".
- The client header now shows a **Gaiia ID** chip.
- For Argentina contacts, the identification form now offers DNI, CUIT, CUIL, and Pasaporte while other countries retain their existing options. Hyphenated CUIT/CUIL values are normalized before the authenticated lookup; the common numeric Gaiia ID contract remains unchanged.
- The advisor can choose automatic contact-country detection or manually select Colombia/Argentina. Changing the document country clears an incompatible selected document type and stale lookup errors while preserving the entered number.

## Key decision

The confirm endpoint used to call `reserveIdentification` before the upstream lookup, which deleted the active conversation context. A missing lookup therefore erased the current client. The reservation now happens only after the lookup finds and validates a client. This is what makes requirement 5 possible. `completeIdentification` still validates the intent version, so concurrent completions keep the existing last-writer behavior.

## Files changed

| File | Change |
| --- | --- |
| `apps/builder/src/features/contacts/api/private.ts` | Reserve after a found lookup. |
| `apps/builder/src/features/contacts/sysbrazo-panel/sysbrazo-panel.tsx` | Shared `IdentificationForm`, unidentified header, other-client section, field errors, Gaiia chip, removed `manualLookup` override. |
| `apps/builder/messages/{en,es,pt-BR,pt-PT}.json` | Updated `identify.description`; added `identify.other.*`, `identify.notFoundDocument`, `identify.notFoundCurrent`; removed unused `identify.notFoundTitle`. |
| `apps/builder/__tests__/sysbrazo-confirm-identity-api.test.ts` | Reservation order and miss behavior. |
| `apps/builder/__tests__/sysbrazo-identification-panel.test.tsx` | Collapsed/expand, miss keeps card, found replaces, field-level errors. |
| `docs/context/feature/contact-sysbrazo-panel.md` | Identity lifecycle rule. |
| `apps/builder/src/features/contacts/contact-inbox-panel.tsx` | Resolve country from contact country/phone and pass it into the Sysbrazo panel. |
| `apps/builder/src/features/contacts/sysbrazo-panel/sysbrazo-panel.tsx` | Country-specific Argentina document options and number placeholder. |
| `apps/builder/src/features/contacts/sysbrazo-panel/sysbrazo-panel.tsx` | Add automatic/manual document-country selection shared by both identification forms. |
| `apps/builder/src/features/contacts/sysbrazo-config.ts` | Argentina document type definitions and CUIT/CUIL normalization. |
| `apps/builder/src/features/contacts/api/private.ts` | Validate Argentina document types and normalize their numbers before lookup. |
| `apps/builder/messages/{en,es,pt-BR,pt-PT}.json` | Add translated document labels and Argentina number example. |
| `apps/builder/__tests__/sysbrazo-identification-panel.test.tsx` | Verify Argentina options and Gaiia ID lookup availability. |
| `apps/builder/__tests__/sysbrazo-confirm-identity-api.test.ts` | Verify hyphenated CUIT/CUIL normalization. |
| `apps/builder/src/features/contacts/__tests__/sysbrazo-config.test.ts` | Verify Argentina normalization and shared validation. |
| `spec/feature/15956/*` | Record feedback addendum, acceptance criteria, tasks, and close-out. |

## Tests run

- `pnpm --filter builder test` — full builder suite, 425 files / 2837 tests passed.
- `pnpm exec vitest run __tests__/sysbrazo-identification-panel.test.tsx __tests__/sysbrazo-confirm-identity-api.test.ts` — 2 files / 34 tests passed after the final formatting edits.
- `pnpm --filter builder check-types` — passed after adding the manual country selector.
- `pnpm --filter builder exec vitest run __tests__/sysbrazo-identification-panel.test.tsx __tests__/sysbrazo-confirm-identity-api.test.ts src/features/contacts/__tests__/sysbrazo-config.test.ts` — 3 files / 46 tests passed.
- `pnpm --filter builder exec vitest run __tests__/sysbrazo-identification-panel.test.tsx` — 1 file / 15 tests passed after adding the manual country selector.
- `pnpm --filter builder i18n:check` — no missing or invalid keys after adding selector labels.
- `pnpm lint` — passed after final selector changes (6367 files checked; five existing large-snapshot size warnings).

## Deviations

- The prototype also shows a **Gaiia ID** pill in the chat header. It is out of scope: ticket #15956 and its acceptance criteria cover only the contact panel, and the reference chat header is a broader mock that does not match `MessageHead`. Not implemented.
- For a Gaiia-only miss, the existing generic not-found copy is reused under the Gaiia field; the ticket only defines copy for a missing document.
- While the context is loading, the "Cliente sin identificar" header is suppressed to avoid labeling an already-identified conversation as unidentified during the initial request.
- The Argentina feedback's separate no-CPE autodiagnostic restriction is not part of this slice and remains pending.

## Next steps / manual QA

1. With a conversation lacking an active identity, submit a nonexistent document: the number field turns red and the message appears below it.
2. Submit a Gaiia ID alone and confirm the lookup succeeds.
3. Identify a client, expand **Consultar otro cliente**, submit a nonexistent document: the card must stay intact and show "Se mantiene {name}.".
4. Submit a valid other document: the card must be replaced and the section must collapse.
5. Confirm the Gaiia ID chip renders for a client with `gaiia_id`.
6. With an Argentina contact, confirm DNI/CUIT/CUIL and the Argentine example are shown; submit a hyphenated CUIT/CUIL and confirm the lookup receives digits only.
7. With a Colombia contact, manually select Argentina and confirm the Argentina-specific document types become available; switching countries clears the document type but keeps the entered number.

No migrations, seeds, service starts, or Git mutations were performed.
