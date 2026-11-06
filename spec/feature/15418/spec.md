# Specification: Chat Fibrazo side — Sysbrazo user synchronization

Part of ticket **#15418**. The primary spec (orchestration, UI, log table, permission) lives in the **sysbrazo** repository (`spec/feature/15418/spec.md`). This file describes the portion of the work that lands in **chatbotx-source** (the ChatbotX platform — production deployment = "Chat Fibrazo"). Both specs are approved/closed together; requirement IDs are shared.

## Ticket and review status

- **URL**: https://redmine.fibrazo.com.co/issues/15418
- **Parent**: #15417 (Autenticación chat Fibrazo). Sibling: #15423 (Google login — sign-in only, must not auto-provision accounts).
- **Tracker**: Feature. MVP-blocking for the Fibrazo portal.
- **Status**: Draft for user review. Implementation is NOT approved.
- **Scope of this file**: `spec.md` in both repositories (required by the SDD process for this ticket). No code until this document and `plan.md` are approved.
- **Goal**: expose exactly what Sysbrazo needs to (a) upsert a synced user (name/username/email/phone), (b) deactivate (sessions revoked + blocked), (c) reactivate — authenticated per environment, reusing the platform's existing invitation/deactivation building blocks.

## What Sysbrazo sends and what Chat Fibrazo does

**Endpoint (proposed)**: `POST /api/internal/sysbrazo/users/sync` (route handler or inert router; **NOT** in `app/api/[[...rest]]`, **NOT** part of the public workspace-token API or `routers/index.ts`).

**Auth**: Bearer shared secret per deployment, env var (e.g. `SYSBRAZO_SYNC_TOKEN`), compared with `crypto.timingSafeEqual`; constant-time, no logging of the secret; missing/empty env = endpoint closed (404 or 401, consistent); dev/prod secrets differ; never committed.

**Request** (single call, single resource):

```json
{ "operation": "upsert | deactivate | reactivate",
  "user": { "name": "...", "username": "...", "email": "...", "phone": "+573001234567" } }
```
For `deactivate` / `reactivate`, `phone` may be omitted (identify by email). `operation` is required; unknown values → 400.

**Response**: `{ ok: true, result: "created|updated|deactivated|reactivated|already_in_state", environment?: string }` or `{ ok: false, error: "<code>", message: "..." }` with HTTP status; errors carry a machine-readable code so Sysbrazo logs and cards render stable texts.

**Behavior**

- `upsert`: find by email within the (single, root) tenant → update `name`/`username`/`phone` (never touch password, roles, workspaces, sessions, `deactivatedAt`); if absent → create unverified user (ROOT tenant) with `name`/`username`/`phone`, then send the **invitation (set-password) email** — single-use, 24 h, exactly the ticket 15137 path (`requestPasswordSetup` with a synthetic platform-tenant request, reusing the same helper used by `/admin/users` creation). Any SMTP failure → `{ ok: false }` and **rollback** of the just-created unverified row (mirrors the existing invite action, no dangling unverifiable accounts).
  - Existing user never gets a re-sent invitation email on every sync; email only on actual create (EX requirement).
- `deactivate`: locate by email (root tenant) → set `deactivatedAt = now()`; **delete every `session` row** for the user (`db.delete(sessionModel)...`); rely on `session.create.before` to block new sessions; idempotent (already deactivated → `already_in_state`, still success).
- `reactivate`: clear `deactivatedAt`; idempotent.
- Unknown/absent email on deactivate/reactivate → `{ ok: false, error: "user_not_found" }` (Sysbrazo logs it; no account is created implicitly).
- Suspended/blocked of platform super admins or environment admins: the same guard semantics as `deactivatePlatformUser` apply (env `PLATFORM_ADMIN_EMAIL` / recovery anchor can never be deactivated through this path).

## Repository evidence (verified)

| Location | Current behavior and consequence |
|---|---|
| `packages/database/src/schema/auth-user.ts` | `User`: `name`, `email` (unique per `(email, tenantId)` via `User_email_tenant_key`), `deactivatedAt`, `onboardingCompletedAt`, `passwordSetupTokenHash(/ExpiresAt)`, `tenantId` default ROOT_TENANT_ID. **No `username`/`phone`.** → new migration |
| `packages/business/src/user/service.ts` | `createPlatformUser` (dup-email throw; ROOT tenant), `deactivatePlatformUser` (sets `deactivatedAt`, deletes all session rows), `reactivatePlatformUser`, `deleteUnverifiedPlatformUser`. → upsert service extends `userService` (no reimplementation of deactivation semantics) |
| `packages/auth/src/server.ts` | `session.create.before` blocks session creation while `deactivatedAt` is set (covers new sessions; deactivation already deletes all rows for CA-10) — reused unchanged |
| `apps/builder/src/features/users/actions/create-platform-user.action.ts` | Production-grade invite: create verified-flag=false user then `requestPasswordSetup({ email, request })` with a synthetic platform request (brand/SMTP/public origin resolved from headers). → the sync endpoint performs the same two steps server-side for `operation=upsert` on **create** |
| `apps/builder/src/features/users/actions/*`, `queries/list-platform-users.ts` | `/admin/users` console: create (invite), deactivate, reactivate behind `superAdminActionClient`. → stays unchanged; super-admin only (decision Q1); the sync endpoint reuses `userService`, not these actions |
| `apps/builder/src/app/auth/sign-up/page.tsx`, `features/auth/sign-up.tsx`, `features/auth/components/email-password-sign-up.tsx` (+ social via `sso-sign-in.tsx`) | Public sign-up surface exists; removal required by CA-04/D7 — no "create account" CTA anywhere on `/auth/*` |
| `apps/builder/src/routers/`, `app/api/[[...rest]]` | Public OpenAPI route + workspace-token surface. The sync endpoint must **not** be registered here; must not appear in `/api/public-spec.json` or scalar-ui |
| `env.ts` | No flags exist to toggle sign-up; feature must be code-removed, not flagged off |

## Acceptance criteria (ticket IDs preserved)

- [ ] **CA-01**: after Sysbrazo create + sync, the paired Chat Fibrazo instance contains the user with name/username/email/phone.
- [ ] **CA-02**: no role is written anywhere as a result of sync (schema has no role link from User).
- [ ] **CA-03 / CA-10**: synced deactivation makes sign-in impossible; zero session rows remain for the user afterwards (unit/integration test asserts `sessionModel` rows). Reactivation restores eligibility (existing sessions are not resurrected — user signs in again).
- [ ] **CA-04**: no self-service account creation: `/auth/sign-up`, email-password registration, social sign-up buttons, and any "create account" link are gone; SSO does not auto-create (verified with #15423). Invitation flow remains solely for Sysbrazo-triggered creation.
- [ ] **CA-05 / CA-07**: N/A endpoints — implemented Sysbrazo-side; this repo only acknowledges the permission-gated caller (Sysbrazo) cannot be verified here beyond correct 200/401 responses.
- [ ] **CA-06** (partial, CF side): upsert for an already-existing email returns `updated`, never a duplicate row; verify `User_email_tenant_key` integrity.
- [ ] **CA-08**: integration verified on `dev-chatbotx.fibrazo.com.co` (or local); prod **not** exercised.
- [ ] **CA-09**: reactivate clears `deactivatedAt` (unit test).
- [ ] **CA-11**: N/A endpoints — logging lives in Sysbrazo.

Additional requirements:

- **EX-CS-01**: request validation (zod): `operation` enum; `user.name`/`user.email` required; email lowercased/trimmed; `username` trimmed, allowed charset `^[A-Za-z0-9._-]{3,64}$` (propose; sysbrazo accepts its validator's output as-is otherwise); `phone` must be E.164-ish `^\+[1-9]\d{6,14}$` if present.
- **EX-CS-02**: the endpoint finds the user in the **root tenant** explicitly (`tenantId` = root) — never reseller tenants — consistent with `createPlatformUser`.
- **EX-CS-03**: `upsert` touching an existing user **never** resends the invitation email, never clears `passwordSetupTokenHash`, and never changes `emailVerified`; fields updated: `name`, `username`, `phone` (and `updatedAt` by the DB).
- **EX-CS-04**: concurrent syncs for the same email are safe: `INSERT ... ON CONFLICT (email, tenantId) DO UPDATE ... RETURNING` **or** a transaction with the unique index; no two accounts for one email, ever (race covered by test).
- **EX-CS-05**: deactivate deletes sessions in the same transaction as the flag update (or in the immediate service call; semantics identical to the platform action being extracted/reused).
- **EX-CS-06**: environment indicator (`environment`, e.g. `development|production`) may be stamped into response/log for Sysbrazo's card; source of truth for it is server config, never request body.
- **EX-CS-07**: every unverifiable detail (tenant, exact route shape, casing) is fixed in `plan.md`; nothing here implies a commit before approval.
- **EX-CS-08**: after removal of sign-up, `/auth/sign-in` renders with **no** registration CTA; unknown-request flows (callback URLs, magic links) remain unchanged.
- **EX-CS-09**: no migration is auto-applied; SQL is inspected before approval; column adds are nullable, no default rewrites, no locks on hot tables beyond default Postgres behavior.
- **EX-CS-10**: observability: endpoint logs one line per call at info (operation, result code, email hash — never the raw token or password); failures at warn with error code.

## Out of scope

- Google/SSO login hardening — ticket #15423 (CA-04 loophole closed there).
- `/admin/users` create button (decision Q1: stays, super-admin only — not touched by this ticket).
- Any backfill or re-invitation of historical users; any data rewrite; deleting existing accounts (never).
- Workspace membership/roles in chatbotx from Sysbrazo (explicitly excluded — D3/D16 of the primary spec).
- Production deployment/verification (blocked — no CF prod exists).
- A new public workspace-token API for user sync (explicitly rejected: this is platform-level, secret-gated).

## Decisions confirmed at review (shared with primary spec)

- **Q1** — RESOLVED: `/admin/users` create affordance stays (super-admin only); nothing removed.
- **Q2** — RESOLVED: `username` stored with **no uniqueness constraint** (option B); login remains by email.
- **Q3..Q6** — RESOLVED, same answers as primary spec (card label from `APP_ENV`; card on user detail page; synchronous inline sync; silent no-op when unconfigured).

## Files to add/modify (high level)

- **NEW migration**: `User` adds `username TEXT` (nullable, **no uniqueness constraint**), `phone TEXT` (nullable, E.164 international format) — in `packages/database`; relations untouched.
- `packages/business/src/user/` — add `upsertSyncedUser` (or similar) reusing `createPlatformUser` + `deactivatePlatformUser`/`reactivatePlatformUser`; export via business index; error codes mapped.
- NEW `app/api/internal/sysbrazo/users/route.ts` (or `src/app/api/...`; exact placement decided in plan): zod validation, timing-safe Bearer check, shared service calls, error mapping, env-guarded.
- REMOVE: `app/auth/sign-up/`, `features/auth/sign-up.tsx`, `features/auth/components/email-password-sign-up.tsx`, social sign-up wiring on the removed page, and every "create account" link; keep `sign-in` page free of registration CTAs; adjust i18n (`en.json`, `es.json`) and tests (remove/rewrite sign-up tests).
- KEEP: `/admin/users` create affordance (super-admin only, invitation flow; decision Q1). The endpoint reuses `userService`, not these actions/buttons.
- Tests: PK/UK race on upsert; session purge; deactivated sign-in rejection (integration to `session.create.before`); CA-04 route absence; invite email only-on-create; rollback on SMTP failure.

## Docs to update on closure

- New `docs/context/auth/sysbrazo-user-sync.md` (or extend `docs/tenancy.md`): contract, headers, envs, examples, failures, rotation of the secret, CA-04 statement.
- `spec/feature/15418/context.md` with the real verification (dev only) and prod-pending note.

## Key dates / versions

- Ticket fixed version `2026/11/10–2026/11/23`; this child blocks the portal's dev launch (authentication epic #15417).
