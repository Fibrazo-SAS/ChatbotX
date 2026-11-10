# Context: authentication audit (#15419)

## Implemented

- Created the append-only `AuthAuditLog` schema and migration, with independent `User.authAuditView` / `User.authAuditExport` flags, snapshot identities and PostgreSQL triggers that reject UPDATE, DELETE and TRUNCATE. The migration was generated and inspected, **not applied**.
- Added `authAuditService.record()` for root-tenant inserts and `listAuthAuditLogs()` for combined filters and pagination. The cursor carries PostgreSQL's full six-digit timestamp precision; converting it to JavaScript milliseconds would skip records between pages.
- Added the root-scoped `/admin/auditoria` console, server-side consultation/export checks, permission toggles and translated labels. Existing `/admin/*` routes keep their super-admin-only layout.
- Added CSV-by-email export through the default worker, with current-permission checks, a consulted-as-of boundary, escaping against spreadsheet formulas and explicit 5 MiB / 50,000-row limits. An export beyond either limit fails without sending a partial attachment.
- Extended the ChatbotX Sysbrazo deactivate receiver to accept optional original administrator metadata and log a successful transition. The Sysbrazo sender itself has not been changed.

## Verification so far

- `pnpm --filter @chatbotx.io/database check-types`, `pnpm --filter @chatbotx.io/database db:check`, `pnpm lint`: passed.
- `packages/business` and `apps/worker` TypeScript checks passed with a 4 GiB Node heap; their default 2 GiB `tsc` commands ran out of memory.
- Focused migration, service/filter/pagination, Sysbrazo route, permission/UI-boundary, CSV worker, mail and export-action tests passed. The full business test suite launched by `pnpm --filter @chatbotx.io/business test -- <file>` was unintentionally unfiltered and timed out; a correctly targeted `vitest run` passed afterward.
- `apps/builder`, `packages/auth`, `packages/business` and `apps/worker` type checks pass (some need a larger Node heap than their default 2 GiB). Focused suites pass: auth hooks (8), builder audit origin/route/layout/query/export/sync (27), business permissions (7), CSV worker (8) and mail (2).
- `pnpm lint` passes.
- Better Auth 1.6.22 behavior was checked against the installed package, not assumed: a real instance with the memory adapter confirmed `ctx.path` is the declared endpoint pattern (`/sign-in/email`, `/callback/:id`, `/magic-link/verify`, `/request-password-reset`), `ctx.request` is the same object passed to `auth.handler()` (so the fallback's `WeakSet` dedup holds), `ctx.context.newSession` is set on success, and a failed sign-in surfaces an `APIError` with status 401. A rejected attempt therefore produces exactly one row.
- `apps/builder/src/proxy.ts` imports the auth instance but Next 16 proxies default to the Node.js runtime, so the new `node:net` import in the origin helper does not break that boundary.
- Pending: runtime HTTP-403 smoke test against a running Next server, and SQL-trigger behavior against a database. Neither can be done without a running app and an applied migration.

## Boundaries and next steps

- The checked-in Caddy config does not prove that `CF-Connecting-IP` and `CF-IPCountry` have a trusted origin. Verify header delivery and block direct-origin/header-forgery access in dev before treating country/IP as trusted. Production Chat Fibrazo does not yet exist.
- Completing Sysbrazo actor-origin delivery requires separate approval in that repository; `reactivate` is not `account_unlocked`. Events owned by #15420–#15423 still need their own flow call sites; CA-01 remains partial.
- Obtain separate approval before applying the migration to any database, running live mail/403 ingress smoke tests, touching infrastructure, committing or deploying.
- Confirm the configured SMTP provider accepts a 5 MiB CSV attachment (about 6.7 MiB encoded). Failed email attempts are logged; there is not yet a user-visible failed-export status.
