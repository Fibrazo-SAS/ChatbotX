# Authentication audit (ticket 15419)

`AuthAuditLog` stores platform authentication events independently of the enterprise, workspace-scoped `AuditLog`. It has no retention job, `updatedAt`, or identity foreign keys. The migration `packages/database/drizzle/20261110172703_auth-audit/migration.sql` rejects `UPDATE`, `DELETE`, and `TRUNCATE` through PostgreSQL triggers. Application code only inserts and reads records. The database owner can still remove the trigger or drop the table; protect that role separately.

Identity fields (`user*`, `targetUser*`, `actorUser*`) are snapshots. A Sysbrazo administrator is identified by name and email in the signed sync payload, not by a Chat Fibrazo user ID. `attemptedIdentifier` preserves the entered email/phone when no matching account exists. The catalog in `packages/database/src/partials/auth-audit.ts` includes future events that tickets #15420–#15423 must instrument. The existing email magic link has separate `email_magic_link_*` events; the phone access link belongs to #15423.

The business-layer `authAuditService.record()` inserts only events attributed to `ROOT_TENANT_ID`. Insert errors are logged but do not throw into authentication. `listAuthAuditLogs()` applies all supplied filters together and uses `(createdAt DESC, id DESC)` as a stable cursor; clients must check current platform consultation permission before calling it. Export reads use the same query with an `asOf` ceiling so later records are excluded.

## Better Auth hook behavior (verified on 1.6.22)

`hooks.after` receives the declared endpoint path in `ctx.path` (`/sign-in/email`, `/callback/:id`, `/sign-in/magic-link`, `/magic-link/verify`, `/request-password-reset`), not the concrete URL. `ctx.request` is the same object passed to `auth.handler()`, which is what lets the request-level fallback skip an event the hook already recorded. A successful sign-in sets `ctx.context.newSession`; failures surface as an `APIError` in `ctx.context.returned`. Do not treat `/sign-in/social` as a login: it returns a provider redirect, so the sign-in is counted on `/callback/:id`.

## Origin data

`CF-Connecting-IP` and `CF-IPCountry` are usable only behind a verified Cloudflare-to-Caddy-to-builder ingress. The checked-in `Caddyfile` forwards to `builder:3000` but does not itself enforce Cloudflare-only ingress or prevent direct-origin access. DNS resolving to Cloudflare is not proof of header provenance. Until the ingress is verified, use country `unknown`; never interpret a missing header as Colombia. The same verification will be required when a production Chat Fibrazo origin exists. Sysbrazo deactivation must send the administrator's original request origin, never its server-to-server request IP; this part requires a separate Sysbrazo change.

## Rollout

The generated migration has not been applied. Applying it to a local/dev database, checking the DB trigger against real UPDATE/DELETE/TRUNCATE attempts, checking Cloudflare header provenance at ingress, and sending an attachment through the configured dev mail service are separate dev verification steps. Do not claim CA-01 complete until #15420–#15423 emit their events.
