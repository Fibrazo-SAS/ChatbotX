# Specification: Identify the client in the chat — lookup, document not found, and client switch

## Ticket

- URL: https://redmine.fibrazo.com.co/issues/15956
- Subject: ChatBotX: Agente - Identificar al cliente en el chat: consulta, documento no encontrado y cambio de cliente
- Tracker: Feature. Priority: Normal. Complexity: Medium.
- Version: 2026/11/24 – 2026/12/07.
- Goal: the advisor identifies the client, corrects a lookup mistake, and switches clients without leaving the chat.

## Sources

- Ticket #15956 requirements and acceptance criteria.
- Seven reference states supplied by the user as a prototype (`a31`–`a41`): unidentified panel, document lookup, document not found, Gaiia ID lookup, identified client, expandable "Consultar otro cliente", and other client not found.
- Redmine feedback from 2026-11-27: identification works for the tested Colombian case; the Argentina customer case needs its document types/numbers and Gaiia ID handled appropriately. A customer without an assigned CPE must not be able to start autodiagnostics (tracked separately from this Argentina slice).
- Existing panel: `apps/builder/src/features/contacts/sysbrazo-panel/sysbrazo-panel.tsx`.
- Existing confirm endpoint: `apps/builder/src/features/contacts/api/private.ts::confirmSysbrazoClientByDocumentAuthenticatedAPI`.

## Problem

The panel can identify a client from scratch, but it cannot switch clients once one is identified. The identification form disappears when a client is active, a missing document renders a generic card instead of a field error, and the confirm endpoint deletes the current conversation identity before it knows whether the new lookup succeeds.

## Requirements

### R1 — Identify with one method

Without an identified client, the panel asks for document type + number, or a Gaiia ID. One of the two is enough. Document type and number must be supplied together.

### R2 — Document not found

A missing document marks the **Número de documento** field in error (red border and message below the field). The message suggests checking the number and type, or looking up by Gaiia ID. The same feedback appears for a missing Gaiia ID, attached to the Gaiia field.

### R3 — Collapsed "Consultar otro cliente"

With an identified client, the panel shows a collapsed **Consultar otro cliente** section above the client card.

### R4 — Expand and replace

Expanding the section shows the prompt "¿No es este cliente?…" and the same lookup form. A successful lookup replaces the current client. A failed lookup keeps the current client and its whole card.

### R5 — Failed switch keeps the current client

A failed lookup from the "Consultar otro cliente" form must not clear, hide, or alter the identified client. The message states that the current client remains.

## Acceptance criteria

- [ ] CA-01 The advisor identifies a client with document only, with Gaiia ID only, or with both when they match (R1).
- [ ] CA-02 A missing document marks the document-number field and shows the defined message (R2).
- [ ] CA-03 The identified panel shows **Consultar otro cliente** collapsed above the client card (R3).
- [ ] CA-04 Expanding shows the prompt and the form; a found client replaces the current one (R4).
- [ ] CA-05 A missing other client leaves the current client card intact and the message says it remains (R5).

### Argentina feedback addendum — current slice

- [x] CA-06 For an Argentina contact, the identification form offers Argentina-appropriate document types while preserving the existing options for other countries.
- [x] CA-07 Argentina document numbers are accepted and normalized by the authenticated lookup without weakening validation for existing document types.
- [x] CA-08 Argentina Gaiia ID lookup uses the supported input format and existing identity-verification flow.
- [x] CA-09 The advisor can override the contact-country suggestion and manually select Argentina or Colombia document types.

Implementation assumption to verify against the current Sysbrazo integration contract: use the contact's ISO country code (`AR`) to select Argentina-specific options; initially support DNI, CUIT, CUIL, and passport. The current lookup API accepts a document number and has a numeric Gaiia ID constraint; do not change the Gaiia ID format unless repository/API evidence requires it.

## Do's and Don'ts

- Reuse the existing `sysbrazoClientMultimediaService` identity lock/version flow; do not add a second identification store.
- Do not clear the current identity before a lookup succeeds.
- Keep translations in `en`, `es`, `pt-BR`, and `pt-PT`; user-facing strings go through `useTranslations`.
- Do not add a Gaiia ID pill to the chat header: ticket #15956 only covers the contact panel, and the reference chat header is a broader mock.
- Do not change the worker identification path; the reserve-late change is scoped to the authenticated confirm endpoint.
- Keep the no-CPE autodiagnostic feedback out of this Argentina-specific slice; it is a separate behavior with its own authorization/eligibility path.

## Docs to update

- `docs/context/feature/contact-sysbrazo-panel.md` (identity lifecycle rule).
