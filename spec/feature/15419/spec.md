# Specification: Registro y auditoría de autenticaciones (Chat Fibrazo side)

Part of ticket **#15419**. Parent: **#15417** (Autenticación chat Fibrazo). Sibling: #15418 (user sync — merged), #15420 (reCAPTCHA), #15421 (reset password), #15422 (inactivity timeout), #15423 (Google + access link sign-in). This ticket primarily affects **chatbotx-source**. Sending the Sysbrazo administrator's identity and request origin with deactivation requires a separately approved change in **sysbrazo**; no new endpoint is proposed.

## Ticket

- **URL**: https://redmine.fibrazo.com.co/issues/15419
- **Parent**: #15417 — MVP phase, order 3.
- **Tracker**: Feature. Priority Normal (High per parent table).
- **Goal**: every authentication event in the portal is recorded in an append-only, never-expiring audit log; a new platform-console section ("Auditoría") lets users with the *consulta* permission filter and view the records; *exportación* permission (separate) enables CSV export delivered to the requester's email. Applies to Colombia and Argentina, in production and development.

## Status

**Specification and plan approved for staged implementation (2026-11-10).** Migration generation, execution and later stages retain their separate approval gates.

## Decisions and pending dependency

1. **Placement and access**: the section lives at **`/admin/auditoria`**, with its own icon in the admin sidebar. Users without consultation permission do not see the entry or the data. A direct visit returns **HTTP 403** with "Acceso no autorizado". All other `/admin/*` routes remain super-admin-only; the route layout must preserve that restriction. Next.js 16.3's `forbidden()` requires the experimental `authInterrupts` flag, so the exact HTTP 403 implementation and its impact on other routes need evaluation in `plan.md` before coding.
2. **Permissions**: two platform-level booleans on `User` — **`authAuditView`** (consulta) and **`authAuditExport`** (exportación), `NOT NULL DEFAULT false`, fail-closed for ordinary users. Administered **only by Chat Fibrazo** (independent of Sysbrazo), via **toggles in `/admin/users/[id]`** (super-admin only), not workspace-member permissions. **`isPlatformSuperAdmin` grants both automatically**, even with both flags unset; super-admins cannot lock themselves out of Auditoría.
3. **Sysbrazo-originated events**: deactivation already reaches Chat Fibrazo through #15418's `POST /api/internal/sysbrazo/users/sync`, but that request currently contains the target email, not the Sysbrazo administrator who acted. Proposed: extend the **existing** `deactivate` sync payload with a snapshot of the administrator (name/email), action time, and original request IP/country when reliably available; Chat Fibrazo records the event after a successful deactivation. The Sysbrazo-to-Chat-Fibrazo HTTP request's IP/country describes the **server**, not the administrator. No new endpoint is needed for this event. Account **unlock** is not the same as #15418's `reactivate` operation; its action/transport belongs to #15423 and must record its own actor and affected user. Sysbrazo code changes require separate approval.
4. **CSV export**: asynchronous. Clicking **Exportar CSV** enqueues a job that builds the CSV with **all fields of every record in the consulted (filtered) result** and **emails it as an attachment to the requester**. The UI shows the "you will receive the file by email" notice. (Not a synchronous download.)
5. **Scope split**: this ticket builds the audit **infrastructure** (table, service, geo, hooks for existing flows, section, permissions, export) and instruments the flows that **already exist** (email+password sign-in, Google SSO sign-in/callback, magic-link email, sign-out, forgot-password request). Events for flows that do not exist yet (reCAPTCHA #15420, reset #15421, inactivity close #15422, access link #15423, account lockout #15423-p11) are wired **inside their own tickets** by calling the same `authAuditService.record()`. The complete event catalog is defined up front so sibling tickets only add call sites.
6. **Country from IP — Cloudflare selected**: infra reports that the Cloudflare proxy is enabled for `dev-chatbotx.fibrazo.com.co`; its DNS resolves to Cloudflare IPs. Use `CF-IPCountry` and `CF-Connecting-IP` at the trusted ingress. Verify that Caddy preserves these values and that direct access or forged headers cannot bypass Cloudflare **before trusting them in immutable records**. Local development uses ngrok and cannot rely on Cloudflare headers. Production Chat Fibrazo does not exist yet; its ingress needs the same checks when created. Never treat a missing/untrusted country as `CO`; store `unknown` and keep the original IP when possible. No GeoIP API call runs during login.

## Sequencing note

The #15417 priority table orders 15418 → 15423 → 15419. This work **inverts 15419↔15423** because 15423 depends on external pieces (Google Workspace OAuth client for `@fibrazo.com`, a phone delivery channel for the access link). User has approved starting with 15419. **Side effect**: this ticket's CAs cannot be fully verified until #15420/21/22/23 land; their events are wired there. Order change to be noted in Redmine by the owner if desired (not done yet).

## Data model (new table)

`AuthAuditLog` — platform-scoped, **append-only**, never expires:

- `id` (bigintAsString, like the rest of the schema), `createdAt` (timestamptz, stored UTC; rendered in the record's country timezone: `America/Bogota` / `America/Argentina/Buenos_Aires`; an unknown country is displayed explicitly without claiming either local timezone).
- `country` (`co` | `ar` | `unknown`) — derived from the IP at insert time.
- `userId` (nullable ID snapshot, **no foreign key** — record stays unchanged even when the user is deleted) + `userName` / `userEmail` snapshot at event time (survives later renames).
- `attemptedIdentifier` (nullable text) — email or phone attempted when the account does not exist (CA-03).
- `method` (nullable): `google` | `email` | `access_link` — only for sign-in events.
- `channel` (nullable): `email` | `phone` | `whatsapp` — only for password-reset events.
- `targetUserId` / `targetUserName` / `targetUserEmail` (nullable) — only for `account_unlocked` / `user_deactivated` ("usuario afectado").
- `event` (enum, see catalog), `result` (`success` | `rejected`), `reason` (nullable text — "motivo del rechazo, del cierre o del bloqueo"), `ipAddress` (text), `userAgent` (text, raw; browser/device parsed for display), `actorUserId` / `actorUserName` / `actorUserEmail` (nullable — the admin who unlocked/deactivated/toggled reCAPTCHA; filled only for those events). A Sysbrazo user ID is **not** a Chat Fibrazo user ID: preserve the Sysbrazo actor's name/email snapshot; only assign a Chat Fibrazo actor ID if its identity is independently verified.
- **Immutability (CA-02)**: no update/delete code path exists anywhere (no service methods, no actions, no API); no purge cron (the existing `purge-audit-logs` targets `AuditLog` only and remains untouched); no FK actions that remove or rewrite rows. The approved plan adds a PostgreSQL trigger rejecting UPDATE and DELETE under normal application/database operation. This table does not carry `updatedAt`. The trigger SQL must be inspected before any migration is applied.
- Indexes: `(createdAt)`, `(country, createdAt)`, `(event, createdAt)`, `(result, createdAt)`, `(userEmail, createdAt)`, `(ipAddress)`.

## Event catalog (defined now; all flow call sites added by owning tickets)

| event | result | method/channel | notes |
|---|---|---|---|
| `sign_in_success` | success | method | via better-auth after-hook |
| `sign_in_rejected` | rejected | method | reason from APIError; attemptedIdentifier when account missing |
| `email_magic_link_requested` | success/rejected | — | legacy email magic-link request; not the future phone access link |
| `email_magic_link_used` | success/rejected | — | legacy email magic-link verification; record sign-in separately when a session starts |
| `sign_out` | success | — | "cierre de sesión por la persona" |
| `sign_out_inactivity` | success | — | reason `inactivity` (#15422 wires it) |
| `access_link_requested` | success/rejected | — | #15423 wires it |
| `access_link_used` | success/rejected | method `access_link` | #15423 wires it |
| `access_link_expired` | rejected | — | #15423 wires it |
| `password_reset_requested` | success/rejected | channel | reason: reCAPTCHA fail / user missing; #15421 wires it (existing forgot-password path emits it too until then) |
| `password_reset_completed` | success/rejected | channel | #15421 wires it |
| `password_reset_failed` | rejected | channel | #15421 wires it |
| `account_locked` | success | — | reason `5_failed_attempts` (#15423-p11 wires it) |
| `account_unlocked` | success | — | actor = admin; unlock action is introduced by #15423, not #15418 reactivate |
| `user_deactivated` | success | — | actor = admin; existing #15418 sync operation is extended in this ticket |
| `recaptcha_disabled` | success | — | actor = admin (#15420 wires it; lives in Sysbrazo) |
| `recaptcha_enabled` | success | — | actor = admin (#15420 wires it; lives in Sysbrazo) |

## Service & integration points

- **`authAuditService`** in `packages/business/src/auth-audit/service.ts` (new, mirrors `auditService` best-effort style but **mandatory-insert, warn-on-failure, never throws into the auth flow**):
  - `record(input)` — accepts country/IP from the verified Cloudflare ingress (or resolves country by a local database if infra cannot provide that guarantee), never defaults to `CO`; reads actor/ip/UA from explicit params (hooks pass them; they run outside `withAuditContext` in better-auth, so context is passed explicitly), inserts via `db`.
  - `listAuthAuditLogs(input)` — filters (AND-combined) + pagination for the section; used by the export job too (no pagination cap).
- **better-auth hooks** (`packages/auth/src/server.ts`, existing `buildDatabaseHooks` area / top-level `hooks.after`):
  - Matcher paths: `/sign-in/email`, `/sign-in/social`, `/callback/:id` (Google OAuth creates the session here), `/sign-out`, `/sign-in/magic-link`, `/magic-link/verify`, `/forget-password`-style reset request path (exact path from `password.mjs` to be pinned in `plan.md`).
  - Failure detection: `ctx.context.returned` carries the `APIError` on failure (verified against better-auth 1.6.22 dispatch); `ctx.body` carries the attempted email/phone.
  - Hooks never block auth: wrap `record` in try/catch + timeout; failures only logged.
- **IP**: validate the ingress trust boundary before using `CF-Connecting-IP`/`CF-IPCountry`. Existing `getGuestClientIp(headers)` takes the first `X-Forwarded-For` hop and explicitly warns that this may be spoofed if the ingress does not overwrite it. UA: raw string stored; browser/device parsed at render time (or stored separately; decided in `plan.md`).
- **Country**: Cloudflare's trusted `CF-IPCountry` maps `CO`/`AR`; all other codes, missing headers and unproxied local requests map to `unknown`. If development does not go through Cloudflare, CA-04 cannot be verified there using this source; the implementation plan must choose a reliable fallback rather than silently reporting Colombia. For Sysbrazo-originated actions, the original actor request origin must be carried separately from the server-to-server sync.

## UI — `/admin/auditoria`

- Route: `apps/builder/src/app/admin/auditoria/page.tsx` (+ `queries.ts`, `schema.ts` following the enterprise audit-logs module's shape, **not** nested in `src/enterprise/`).
- Sidebar: new item in `AdminSidebar` (icon `ScrollTextIcon` or similar), rendered for users with `authAuditView` **or** platform super-admins. Other admin items stay super-admin-only.
- Gate: `/admin/auditoria` must allow users with consultation permission while all other `/admin/*` remain super-admin-only; preserve separate server-side checks for query and export. Direct URL without permission → HTTP 403 + "Acceso no autorizado", no records in response. Plan the route/layout separation explicitly; the current `/admin/layout.tsx` rejects non-super-admins for every child route.
- **Filters**: one filter bar; any combination applies with AND **only when Consultar is clicked** (no live query): usuario (text, matches name or email), rango fecha y hora (from/to), país, evento, resultado, motivo, método, IP. Motivo may be a text filter; whether to offer suggestions is only a UI detail, not a constraint on combining filters.
- Table: server-side pagination, columns: Fecha y hora (local), País, Usuario (nombre · correo), Método/Canal, Usuario afectado, Evento, Resultado, Motivo, IP, Navegador/Dispositivo. Empty state + "sin resultados".
- **Exportar CSV** button rendered **only** with `authAuditExport`. Click → enqueue `exportAuthAuditAction` → worker job (`apps/worker`) generates CSV (**all fields, all rows of the current filter, no pagination cap**) and emails it as attachment to the requester via `@chatbotx.io/mail` (new `sendMail` attachment support — nodemailer already supports attachments; `packages/mail` gains an optional `attachments` param + an `authAuditExport` email template). UI shows the "export sent to your email" notice (point 9 of the ticket).
- All strings via `useTranslations()` (`auditoria.*` keys; `en.json` source + `es` values where the portal is Spanish-first for these screens — matches #15423's Spanish direction).

## Permissions administration

- Two toggles added to `apps/builder/src/app/admin/users/[id]/` detail page (super-admin only), same interaction pattern as the per-workspace permission toggles from #15418 follow-up (auto-save). Toggling off `authAuditView` revokes section access for an ordinary user; platform super-admins retain implicit access.
- Reads: `authAuditView` / `authAuditExport` read via the same cached user lookup used by the admin pages.

## Acceptance criteria mapping (ticket IDs preserved)

- [ ] **CA-01**: every listed event generates a record with all fields — *partial in this ticket*: existing flows now; remaining events wired by #15420/21/22/23. Catalog + service define the contract up front.
- [ ] **CA-02**: records are never edited/deleted/expire — new append-only table; no mutation path or purge cron; database trigger rejects UPDATE/DELETE and tests verify it.
- [ ] **CA-03**: nonexistent account → record stores attempted identifier (sign-in failure path verified by test).
- [ ] **CA-04**: country derived from the person's IP (trusted Cloudflare ingress, or a verified local database fallback; `unknown` is not silently coerced to Colombia); test CO/AR, untrusted headers, and local/unresolvable IPs.
- [ ] **CA-05**: section visible/reachable only with consulta permission or platform super-admin status (server gate + sidebar + direct-URL HTTP 403 test).
- [ ] **CA-06**: filters combine; Consultar shows results (query test + action test).
- [ ] **CA-07**: Exportar CSV only with exportación permission (render + action-side re-check).
- [ ] **CA-08**: export contains all fields of each filtered record and is emailed as CSV attachment (job test with MailHog/stubbed transport; column completeness test).
- [ ] **CA-09**: verified in development first (local docker stack + MailHog).

Additional requirements:
- **EX-01**: every record carries `userAgent`; browser/device derivation may degrade to raw string.
- **EX-02**: export job is bounded (e.g. max rows guard + streaming write to /tmp then attach); failures retried by the queue; failure emits a *rejection*-style log line but never a user-facing crash.
- **EX-03**: audit insert failure never blocks sign-in (warn-logged).
- **EX-04**: no plaintext secrets or tokens in records; `attemptedIdentifier` stores email/phone only.
- **EX-05**: migration is additive (new table + 2 `User` columns), nullable/defaulted, no rewrites.
- **EX-06**: Spanish UI copy for the section; keys in `en.json` (check existing `fields.*` keys before adding new ones — invariant 7).
- **EX-07**: `/admin/auditoria` excluded from workspace-scoping/white-label tenancy — it is platform-level like the rest of `/admin`.
- **EX-08**: a Sysbrazo admin's IP/country comes from the **original administrator request**, not from the subsequent server-to-server request received by Chat Fibrazo.

## Out of scope

- Implementation of #15420/21/22/23 flows (they only call `authAuditService.record`).
- Enterprise `AuditLog` changes (untouched).
- Sysbrazo UI for audit (Sysbrazo has its own "Auditoría reciente" in the user view per #15423-p11).

## Pending before plan approval

1. Cloudflare is selected for development based on infra's report and the domain's DNS. Still verify header delivery to the builder and that the origin cannot be reached or supplied forged Cloudflare headers directly; otherwise do not trust the country field. Local/ngrok requests have no trusted Cloudflare country. Production Chat Fibrazo does not exist yet: verify the same ingress properties when it is deployed; no production test is claimed now.
2. The Sysbrazo change must be scoped and approved separately: add original actor identity/time/IP/country to the existing deactivate sync call. #15423 owns the future unlock action. The CF audit record should not claim that a Sysbrazo server IP identifies the administrator.
3. Before coding HTTP 403, evaluate the impact of Next.js 16.3's experimental `authInterrupts` configuration and choose a safe implementation that does not change authorization on other `/admin` routes.

## Repository evidence (verified 2026-11-06)

| Location | Current behavior / consequence |
|---|---|
| `packages/database/src/schema/enterprise/audit-log.ts` | `AuditLog` is workspace-scoped, `workspaceId` NOT NULL + cascade, purged by `purge-audit-logs` (90 d) → unusable; new append-only platform table required |
| `packages/business/src/audit/service.ts` + `audit/context.ts` | Existing workspace audit pattern (best-effort enqueue to queue) — style reference; new service is separate (platform, insert-direct, no purge) |
| `packages/auth/src/server.ts` | better-auth 1.6.22; `buildDatabaseHooks` already has `session.create.before = guardDeactivatedUserSession`; top-level `hooks.after` supported (better-auth `hooks` config; `ctx.context.returned` carries response or `APIError` on failure — verified against dispatch source) |
| `packages/auth/src/server.ts` plugins | `magicLink({ sendMagicLink })` active — paths `/sign-in/magic-link` (request) and `/magic-link/verify` (use) confirmed in installed better-auth source |
| `apps/builder/src/features/auth/sign-in.tsx` | Sign-in UI is English today (rewritten by #15423); instrumentation at better-auth layer survives rewrite |
| `apps/builder/src/app/admin/layout.tsx` + `features/admin/components/admin-sidebar.tsx` | `notFound()` for non-super-admins in the parent layout; separate route authorization is needed so the audit page can admit non-super-admin viewers without admitting them elsewhere |
| `apps/builder/src/app/admin/users/[id]/page.tsx` + `features/users/components/platform-user-detail.tsx` | Per-platform-user detail with super-admin-only toggles — add the two audit toggles here |
| `apps/builder/src/lib/rate-limit/guest-rate-limit.ts` (`getGuestClientIp`) | First `X-Forwarded-For` hop is trusted only when the ingress overwrites inbound XFF; verify trust before using it in an immutable audit record |
| `packages/mail/src/index.ts` + `transport.ts` | nodemailer-based, no attachment support today → add optional `attachments` (additive) |
| `apps/worker` queue infra | Existing job pattern for async export (`DefaultJobAction` etc. in `@chatbotx.io/worker-config`) |
| `packages/database/src/schema/auth-user.ts` | `User` has no audit permission columns → additive migration |
| `Caddyfile` + `docs/deploy/2026-09-04-dev-server-runbook.md` | Dev ingress is Caddy; neither file confirms Cloudflare proxying. Header origin/trust needs infra confirmation; no MMDB dependency is needed if that is guaranteed |
| CSV | No CSV writer in repo (`csv-parse` is read-only, other package) — hand-rolled escaped writer or minimal dep in `plan.md` |

## Skills & rules to load

`drizzle-database`, `builder-ui-i18n`, `worker-development`, `security-review` (auth-adjacent), `reliability-concurrency` (async export job), `testing-workflow`, `human-writing`. Rules: `.agents/rules/data-access.md` (no direct `db` in app layer — via service), invariant 7 (i18n mandatory), invariant 9 (no `db` in apps — `authAuditService` lives in `packages/business`).

## Docs to update (on close)

- `docs/context/auth/auth-audit.md` (new) — table, event catalog, permissions, export flow, sibling-ticket contract.
- `docs/context/integrations/chat-fibrazo-user-sync.md` only if the internal endpoint doc is extended (likely cross-link instead of edit).

## Plan approval gate

`plan.md` (files, migration SQL, job shape, exact better-auth hook paths, test matrix) — **requires explicit approval before any implementation**.
