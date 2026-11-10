# Plan: authentication audit for Chat Fibrazo (#15419)

## Approval status

- Specification: approved for planning on 2026-11-10. Cloudflare selected for country attribution; infra reports the dev domain is proxied. DNS resolves to Cloudflare IPs, but backend header delivery and origin-bypass protection have not been verified.
- **Staged implementation approved 2026-11-10.** Stage 1 schema changes are underway; migration generation, tests and subsequent stages retain separate approval gates.
- Sysbrazo changes, applying a migration, running tests that modify state, touching dev infrastructure, deployment, commit, and push each need their own explicit approval. This plan's approval does not authorize production actions.

## Goal and scope

Build a permanent platform-level record of authentication events and an `/admin/auditoria` consultation and email-CSV export surface. Record flows that exist today; expose a typed recording contract for #15420 (reCAPTCHA), #15421 (password reset), #15422 (inactivity), and #15423 (phone link, lock/unlock, corporate Google rules). Do not mark CA-01 complete until every sibling flow actually emits its events.

The existing enterprise `AuditLog` is **not** reused: it is per workspace, has cascading deletion, and is purged by `purge-audit-logs` after its configured retention window.

## Implementation steps (separate approval gates)

### 1. Data contract and migration — database package

- `packages/database/src/partials/auth-audit.ts`, `src/partials/index.ts`: event, result, sign-in method, channel, and country types. Use database enums for closed sets; reason is nullable text.
- `packages/database/src/schema/auth-audit.ts`, `src/schema/index.ts`, `src/types.ts`: `AuthAuditLog` with immutable UTC timestamp, event/result, method/channel, country, IP, UA, user name/email snapshots, attempted identifier, affected user snapshots, and actor snapshots. Store Sysbrazo actor identity as an external snapshot, not as a foreign key to a Chat Fibrazo user. Use IDs as optional text snapshots; **no FK with cascade or set-null** on the audit table (both can alter or remove historic rows). Index time, user/attempted identifier, event, country, and IP for filtered/paginated reads. No retention job. Add `User.authAuditView` and `User.authAuditExport` (non-null, default false).
- `packages/database/src/relations/auth-audit.ts`, `src/relations/index.ts`: register the new table; **both** import and spread in the relations index, per repo invariant. Relation metadata must not impose a database FK that updates/deletes audit rows.
- `packages/database/drizzle/<generated>_auth-audit/migration.sql` and snapshot: generate and inspect additive SQL. **Recommended amendment to the spec:** add a PostgreSQL `BEFORE UPDATE OR DELETE` trigger that rejects mutation of `AuthAuditLog`; no app update/delete methods and no purge job alone cannot enforce CA-02 against an accidental SQL mutation. This also requires the table to keep actor/target IDs as snapshots (no cascading FK). Do not apply the migration without a separate explicit approval.
- Tests: attempts to UPDATE or DELETE audit records must fail at DB level; deletion/rename of a user must not erase audit history; no other app table's retention job must include this table. Do not claim that a DB superuser or physical backup can never delete data; CA-02 applies to normal application/database operation.

**Decision for approval:** the DB trigger expands the approved spec's code-level-only immutability rule. It is proposed because the ticket explicitly says records cannot be edited/deleted. If rejected, document CA-02 as not fully enforced and do not mark it complete.

### 2. Trusted source of IP and country — developer app and business service

- `apps/builder/src/lib/auth/` (new origin helper): accept `CF-Connecting-IP` and `CF-IPCountry` **only on trusted Cloudflare ingress**. Map `CO`/`AR`; all other/invalid/missing countries → `unknown`. Store no claimed country from a client body or an untrusted `X-Forwarded-For`. `getGuestClientIp` explicitly warns that its first-hop XFF can be spoofed, so do not reuse it unconditionally for immutable audit entries. Retain UA independently of geolocation. Under local/ngrok requests report unknown, not Colombia.
- `packages/business/src/auth-audit/service.ts` + `packages/business/src/index.ts`: one insert-only `record` API accepting validated origin and explicit user/actor snapshots, with server-side list and cursor-paged export reads. Scoped to the **root platform tenant**: auth instances also serve white-label reseller tenants; never expose their events in the platform audit. Use stable, sanitized rejection reasons, not raw Better Auth error messages. Avoid logging tokens, OAuth code/state, passwords, or raw request bodies.
- `Caddyfile` and/or infra settings **only if a separate infra approval is granted**: verify headers forwarded to builder; prevent origin bypass and client-forged Cloudflare headers (trusted proxy/firewall). DNS pointing at Cloudflare proves neither property. Dev smoke test: inspect a controlled request inside the app, with no public endpoint exposing headers; test missing/spoofed headers and direct-origin attempts. Production needs its own check when it exists.

**Safety stop:** if dev ingress cannot guarantee header provenance, do not ship attribution based on arbitrary headers. Revisit the fallback choice and get an amended plan approved; no silent `CO` default.

### 3. Instrument existing auth events

- `packages/auth/src/server.ts`: expose a typed, optional `onAuthAuditEvent` callback in `AuthConfig`, wired into a top-level better-auth `hooks.after` only after proving it runs on both success and rejection in installed better-auth 1.6.22. Keep `@chatbotx.io/auth` reusable; do not import a builder-only IP helper into it. Distinguish redirect initiation from actual OAuth callback success, and link request from link consumption; do not log a successful login merely for starting `/sign-in/social`.
- `apps/builder/src/lib/auth/auth.ts` and `auth-instances.ts`: pass the same callback to the default and all per-credential social auth instances; otherwise Google/Facebook callbacks routed through cached auth instances will be missed. `apps/builder/src/app/api/auth/[...all]/route.ts` already binds the tenant and relays OAuth callbacks: audit only the relevant platform tenant and ensure relay redirects do not duplicate success events. Test rejection with nonexistent email, wrong password, rejected/deactivated account, successful sign-in, explicit sign-out, magic-link email request/use, and existing password-reset request as applicable. Do not mislabel the legacy **email** magic link as the future **phone** access link.
- Do a small endpoint characterization test first: prove whether `hooks.after` sees errors on `/sign-in/email`, callback failures, magic-link expiry, and password flows. For failures outside those hooks, add an explicit audited wrapper around the auth route's handler, with tests preventing duplicates. Audit insert failures must be logged/alerted; they must not break sign-in. This is a known tension with CA-01 (complete auditing) and needs operational monitoring.

### 4. Platform permissions and audit page

- `packages/business/src/user/service.ts`: explicit, per-user `authAuditView`/`authAuditExport` update and current-user checks, restricted to `ROOT_TENANT_ID` accounts. Only platform super-admins may grant/revoke. `isPlatformSuperAdmin` implies both permissions. Non-super-admin export permission **alone** never grants access to the records. Verify that a reseller account with an accidentally set flag cannot enter the root platform audit.
- `apps/builder/src/features/users/{schema/platform-user.ts,queries/get-platform-user-by-id.ts,components/platform-user-detail.tsx}` + new `actions/update-auth-audit-permissions.action.ts`: toggles in `/admin/users/[id]`; action re-checks super-admin on the server, not just UI. Fetch fresh permissions for server-side read/export checks so revocation works without a stale session.
- `/admin/auditoria` with its own route group outside the current `app/admin/layout.tsx` gate, e.g. `apps/builder/src/app/(audit-console)/admin/auditoria/{layout,page,forbidden}.tsx`. This resolves to the same URL without weakening the super-admin-only guard on existing `app/admin/*`. Reuse `ManageLayout`/`AdminSidebar` with an **explicit** server-derived `isPlatformSuperAdmin` and audit permission flag. Hide all other admin sidebar entries for audit-only viewers. Use Next.js HTTP 403 + translated "Acceso no autorizado" (Next 16.3 `forbidden()`/`forbidden.tsx` requires `experimental.authInterrupts` in `apps/builder/next.config.ts`; test the flag on existing routes and do not silently return HTTP 200 instead). Independent permission checks at every list/export server boundary.
- `apps/builder/src/features/auth-audit/{schema,queries,components,actions}/...` (new module): one filter bar (user name/email or attempted identifier, date/time range, country, event, result, reason, method, IP), apply **AND only when Consultar is clicked**; server-side pagination, validated bounded inputs, stable newest-first ordering and local-time display for CO/AR. `Motivo` is text-searchable; suggestions are optional, not a separate blocking decision.
- `apps/builder/messages/{en,es,pt-BR,pt-PT}.json`: translate new UI strings in the actual locales shipped by this repo. Never hardcode user-facing strings.

### 5. Filtered CSV delivered by mail

- `packages/worker-config/src/queues/default/index.ts`: new `exportAuthAudit` job type with requester ID, validated filter snapshot, consulted-as-of timestamp, request ID. No untrusted email address or arbitrary output path in the job payload.
- `apps/builder/src/features/auth-audit/actions/export-auth-audit.action.ts`: require *both* consultation and export permission on the server (or platform super-admin); enqueue for **the filters last applied by Consultar**, not draft input or a client-supplied email. Freeze an `asOf` boundary so later events do not appear in the emailed result. Return an acknowledgement after enqueue succeeds.
- `apps/worker/src/default/handlers/export-auth-audit.ts` and `apps/worker/src/default/worker.ts`: process platform-level export (no workspace/blocked-owner guard), re-check the requester's current permissions and destination email before sending; page through all matching rows, not just the UI page. Escape CSV fields, including formula injection, and bound total size/row count to the SMTP provider's actual attachment limit. An unbounded email attachment cannot be guaranteed for arbitrary result sizes: if it exceeds the configured limit, fail clearly rather than silently truncating or claiming that "all records" were sent. Discuss multi-part delivery if real data exceeds the limit.
- `packages/mail/src/index.ts`: dedicated audit-export email using the existing platform SMTP transport, with `text/csv` attachment and failure reporting. Record request status and idempotency outside the append-only audit table if needed to prevent duplicate sends on worker retry; SMTP delivery has an unavoidable ambiguous-ack window.
- Tests: filters/ordering match list and export; CSV includes every required column and preserves UTF-8, no Excel formula execution, no partial attachment reported as complete; non-exporter cannot enqueue; revocation after enqueue prevents sending; email goes only to the requesting account.

### 6. Sysbrazo-originated events — separate repository approval

- `../sysbrazo/app/Services/ChatFibrazo/ChatFibrazoSyncService.php` and existing `UsersController` deactivate caller: add to the **existing** authenticated sync payload the performing administrator's name/email, action time, and original client IP/country from the Sysbrazo request if trusted. Existing `performed_by_user_id` only exists in Sysbrazo's sync log; it is not sent to Chat Fibrazo today. Do not copy the Sysbrazo server-to-server IP/country into the administrator's audit record.
- `apps/builder/src/app/api/internal/sysbrazo/users/sync/route.ts` + service: accept optional validated actor snapshot in the `deactivate` payload; record `user_deactivated` **only on actual state change**, not `already_in_state` retries, after a successful sync. Do not confuse `reactivate` with `account_unlocked`; unlock belongs to #15423. Test 401/400, protected user, idempotent retry, actor validation and missing actor (older Sysbrazo deployments).
- If exact-once recording of a successful deactivate must survive DB failures, place the state change and audit INSERT in one business transaction. This changes the current two-step deactivation implementation and needs explicit test/approval; otherwise acknowledge and monitor the possible gap. No Sysbrazo edits or deployments are authorized by this plan alone.

## Main risks and review points

| Risk | Mitigation / decision |
|---|---|
| High: forged IP/country | trusted Cloudflare-to-Caddy-to-builder ingress; test direct-origin bypass and header spoofing before relying on CF headers |
| High: audit-only user gains other `/admin` routes | separate route group; leave current `/admin/layout.tsx` authorization intact; direct route and action tests |
| High: no deletion/edit guarantee | propose DB-level mutation-deny trigger plus snapshot-only identities; explicitly approve this spec amendment |
| High: reseller event leakage | root-tenant scope on capture and every query/export; do not aggregate tenant data into platform audit accidentally |
| Medium: lost/duplicate events | characterize Better Auth hooks, guard against OAuth relay duplication, monitor insert failures, idempotent Sysbrazo transition |
| Medium: huge CSV or SMTP failure | bounded streaming, transparent failure, retry policy; attachment limit may need a product decision |
| Medium: 403 Next experimental interrupt | test `authInterrupts` behavior and route-specific forbidden UI before enabling globally |

## Verification and governance

1. On implementation approval: code/schema/tests in the listed paths, no unrelated cleanup. Generating a migration and `pnpm install` (if any dependency is needed) are state-changing commands and require explicit approval for those operations. Inspect migration SQL; **do not run `db:migrate` automatically**.
2. Tests (after separate execution approval): focused auth hooks, service queries/filter AND logic, table immutability, layout/permission/403, CSV worker and email; then `pnpm lint`, touched workspace `check-types`, affected Vitest suites and coverage (never bypass threshold).
3. Dev-only end-to-end: with separate approval, apply migration to local/dev DB, exercise success/rejected login and Sysbrazo deactivation, verify CO/AR from trusted Cloudflare and MailHog/SMTP export. Do not claim production validation before the production deployment exists.
4. On closure: write `spec/feature/15419/context.md` and `docs/context/auth/auth-audit.md`. Mark CA-01 partial until #15420/21/22/23 wire their currently nonexistent flows; record that limitation in Redmine only with separate approval.

## Approval request to present

Approve implementation **by steps**: (1) DB contract/migration (including trigger amendment), (2) Cloudflare-safe audit service and existing auth flows, (3) admin UI/permission gates, (4) export, (5) Sysbrazo extension under separate repo approval, (6) dev verification with migration approval. Stop and re-request approval if trusted ingress, audit-hook behavior, or email attachment limits require a materially different design.
