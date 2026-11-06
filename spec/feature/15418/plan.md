# Plan: Chat Fibrazo side — Sysbrazo user synchronization

Status: Draft for user review. **Accepting this plan is the approval gate before any code changes.**
Scope: `chatbotx-source` repository only (the ChatbotX platform; production deployment = Chat Fibrazo).
Authoritative requirement: `spec.md` in this directory + `sysbrazo/spec/feature/15418/spec.md` (primary spec, integration contract).

## Approach

Add two nullable columns to `User`, expose one internal, secret-authenticated sync endpoint (`upsert | deactivate | reactivate`) that reuses the platform's existing user lifecycle code (invitation flow, deactivation with session purge, reactivation), then remove the public self-service sign-up. No public API changes, no workspace-token scope, no SSO changes (sibling ticket #15423).

```
Sysbrazo (any environment)  ──POST──►  /api/internal/sysbrazo/users/sync        (Bearer = SYSBRAZO_SYNC_TOKEN; not public)
                                        zod validates {operation, user}
                                        ├─ upsert      → find by email (ROOT tenant) → update name/username/phone
                                        │                └─ missing → create unverified + invitation (ticket 15137 path)
                                        ├─ deactivate  → isSuperAdmin? protected_user : deactivatePlatformUser()
                                        │                (sets deactivatedAt, deletes ALL session rows; hook blocks new logins)
                                        └─ reactivate → reactivatePlatformUser() (clears deactivatedAt; idempotent)
                                        → {ok:true, result:created|updated|deactivated|reactivated|already_in_state}
                                        → {ok:false, error, message} otherwise (401 for auth problems, code for domain)
```

## Ordered steps

### C1 — Migration (approval: inspect SQL before apply; never auto-applied)

1. Edit `packages/database/src/schema/auth-user.ts` — add:
   - `username: text()` (nullable, no constraint — Q2/B);
   - `phone: text()` (nullable; E.164 string like `+573001234567`).
   No new table ⇒ `relations/index.ts` untouched (AGENTS invariant N/A here).
2. Generate SQL with `pnpm --filter @chatbotx.io/database make:migration add-username-phone-to-user`; **`.sql` file inspected & approved before anyone runs `db:migrate`** (G2).
3. Rollback-safe: both columns nullable, no defaults rewrite, no indexes (login stays via email; no read path needs them yet).

### C2 — Business service (reuse, don't reinvent)

4. `packages/business/src/user/service.ts` — extend `UserService`:
   - `findByEmail(email: string)` — root-tenant lookup (current `createPlatformUser` does a plain lookup; keep the same semantics & constrain to root tenant explicitly once query module exposes it, else keep existing pattern).
   - `upsertSyncedUser({ name, username?, phone? }: { email: string; ... })`:
     - normalization: `email = trim+lowercase`; `name` trimmed; `username` trimmed (`^[A-Za-z0-9._-]{3,64}$`, else `username: invalid` → validation happens in route, service stays dumb); phone must match `^\+[1-9]\d{6,14}$` when present;
     - existing row → `update ... set name, username, phone ... where id` → `{ result: "updated" }` (NEVER touches email, `emailVerified`, passwords/token hashes, workspaces, roles, `deactivatedAt`);
     - missing → insert with `emailVerified=false`, ROOT tenant; return `{ result: "created", user }` — invitation email is sent **by the caller** (route) so service stays sync-free;
     - race on unique `User_email_tenant_key` (concurrent upsert) → catch, re-run as update, return `"updated"`;
     - rollback: on invitation failure caller invokes existing `deleteUnverifiedPlatformUser(user.id)`.
   - `deactivateReactivateSyncedUser(email, kind)`: root find → missing ⇒ `{ ok: false, error: "user_not_found" }`;
     - deactivate: if `isSuperAdmin(user)` ⇒ `{ ok: false, error: "protected_user" }` (never deactivate the recovery anchor); else `deactivatePlatformUser(id)`; report `already_in_state` if `deactivatedAt` was already set.
     - reactivate: `reactivatePlatformUser(id)`; report `already_in_state` if already active.
   - Export via existing `packages/business/index.ts` barrel pattern used by routes; types from `@chatbotx.io/database/types`.
5. `requestPasswordSetup` (already used by the 15137 invite action) is called by the route with a **synthetic platform Request built from the incoming request's headers** — exactly the pattern in `apps/builder/src/features/users/actions/create-platform-user.action.ts` (`new Request(env.NEXT_PUBLIC_BUILDER_URL, { headers })`), so brand/SMTP/public origin resolve for the paired deployment (dev-chatbotx.fibrazo.com.co today), not for Sysbrazo's host.

### C3 — Internal endpoint (new, only for this contract)

6. NEW `apps/builder/src/app/api/internal/sysbrazo/users/route.ts`:
   - `POST` only; 405 otherwise; no OpenAPI tags, no scalar-ui visibility, not in `routers/`.
   - Auth: `SYSBRAZO_SYNC_TOKEN` env (empty/missing ⇒ `401` with no detail; logged once at startup). Compare with `crypto.timingSafeEqual(Buffer.from(got), Buffer.from(EXPECTED))`; never log the token or the compare buffers.
   - Body (zod): `{ operation: z.enum(["upsert","deactivate","reactivate"]), user: { name, email, username?, phone? } }`; `deactivate|reactivate` require `email` only; `upsert` requires `name`,`username`,`phone` as per Sysbrazo payload; unknown fields stripped/rejected per `strict()` decision (choose `.strict()`).
   - Response codes: `200 {ok:true,result:...}`; `400` schema error (`code:"schema"`); `401` auth (`code:"unauthorized"`); `404` when operation needs existing user and none (`code:"user_not_found"`); `409` for protected anchor (`code:"protected_user"`); `500` otherwise (`code:"internal"`) — always JSON, never stack traces.
   - Success path for `upsert:created`: create → `requestPasswordSetup` → on failure: rollback unverified row → `500 {ok:false,error:"invite_failed", message}` (Sysbrazo logs; re-run of the button re-tries cleanly because the row is gone).
   - Success path for `upsert:updated`: **never** sends invitation email.
   - Observability: one `logger.info` per request: `{ operation, result, emailHash (sha256 of email — never raw) }`; warn+code on failures; token never present.
7. `.env.example` (and `.env` guidance in docs): add `SYSBRAZO_SYNC_TOKEN=""` with comment "server-to-server only; shared with paired Sysbrazo deployment; empty disables the endpoint".

### C4 — CA-04: remove public self-service sign-up

8. REMOVE (files):
   - `apps/builder/src/app/auth/sign-up/page.tsx` (+ directory cleanup);
   - `apps/builder/src/features/auth/sign-up.tsx`;
   - `apps/builder/src/features/auth/components/email-password-sign-up.tsx`.
9. REMOVE references: grep `auth/sign-up` and `sign-up` across `apps/builder` — expected remaining references to delete: any "create account / sign up" CTA on `app/auth/sign-in/page.tsx` / `features/auth/sign-in.tsx` (remove link, keep sign-in form untouched), `AcceptTermsAndPolicy` still used by sign-in? verify usage before deleting; i18n keys left unused are kept (no functional impact; removal deferred to a cleanup ticket).
10. SSO remains: social sign-in buttons stay as-is visually, but in combination with #15423 they sign in **only existing** users; no account creation occurs on any existing or new path after C4+C11.
11. Guardrail check (manual + spec checklist): `rg -n "/auth/sign-up" apps/builder` ⇒ zero hits; `rg -n "signUpEmail\|sign-up" packages/auth` ⇒ only better-auth internals.

### C5 — `/admin/users` (Q1 resolved: keep)

12. No changes. The create (invite) affordance stays, super-admin only; the sync endpoint does not touch it and its server action is not imported by the endpoint (service only).

### C6 — Docs

13. NEW `docs/context/auth/sysbrazo-user-sync.md`: contract (endpoint, headers, env var, example curl, response codes), onboarding checklist for dev (deploy → set `SYSBRAZO_SYNC_TOKEN` in CF dev → set Sysbrazo settings → smoke test), secret rotation, failure codes and what they mean, CA-04 statement, and the reminder that SSO sign-in must never create accounts (enforced in #15423).

### C7 — Tests (vitest, `vi.mock` everywhere; no real DB/network/SMTP)

14. NEW `apps/builder/__tests__/sysbrazo-users-sync-route.test.ts`:
    - 401 when token missing/mismatched; 405 non-POST; 400 schema; never 200 with bad body;
    - upsert create path: service mocked — assert invite is requested once, headers synthesized from request, rollback on invite failure;
    - upsert update path: name/username/phone written; email untouched; **no invite call**;
    - deactivate: `userService.deactivatePlatformUser` called; `protected_user` when service throws that path (mock) — route maps to 409;
    - reactivate: `already_in_state` when applicable;
    - `user_not_found`: 404 code; unknown-user deactivate creates nothing;
    - no `/api/internal/*` route appears in `routers/` or public spec (static grep test optional; manual check noted).
15. NEW `packages/business/__tests__/user-upsert-synced-user.test.ts` (mocks drizzle-ish surface to the extent feasible without live DB — mirror `coexist.service.test.ts` style; if not feasible, cover via route tests with mocked service + note).
16. Full gate later: `pnpm lint` + `pnpm --filter builder lint` (typecheck) + targeted tests. Coverage thresholds untouched.

## Risks

| Risk | Level | Mitigation |
|---|---|---|
| Endpoint leaked publicly (spec/docs lists) | Medium | Not in any public spec/router; Bearer required; docs-internal only; verify scalar-ui absence |
| Token compromise (dev→prod reuse of secret) | Medium | Distinct tokens per environment; rotation documented; empty-by-default |
| Sign-up removal breaks stale references | Low | grep-driven C4 step; build/typecheck as safety net; rollback = revert commit |
| Invitation email failure leaves dangling unverified user | Low | Same rollback as production invite action (deleteUnverifiedPlatformUser) |
| Race creates duplicate account | Low | Unique index `User_email_tenant_key`; catch→retry-as-update path |
| Test suite hits real DB/SMTP | Low | `vi.mock` everywhere (precedent: coexist.service.test.ts); assert no real connections |

## Approval gates

- **G1 — this plan approved** (required before code).
- **G2 — migration SQL approved** before apply; `db:migrate` never runs without explicit OK (AGENTS.md hard rule).
- **G3 — commands**: `pnpm lint`, typecheck of touched workspaces, targeted tests — exact commands confirmed with user before execution.
- **G4 — deploy CF dev** (dev-chatbotx.fibrazo.com.co) — explicit approval per environment.
- **G5 — prod**: blocked (no CF prod exists) — independent approval later.

## Out of scope

Google/SSO hardening (#15423), reconciliation of legacy CF users (D13), workspaces/roles sync (never), `/admin/users` UI changes, public OpenAPI/workspace-token sync APIs (rejected), prod rollout.

## Files touched (index)

- EDIT `packages/database/src/schema/auth-user.ts` (+2 nullable columns)
- NEW `packages/database/drizzle/XXXX_add_username_phone_to_user.sql` (generated; inspected before apply)
- EDIT `packages/business/src/user/service.ts` (+ upsert/deactivate/reactivate sync paths; reuse invite/deactivation code)
- EDIT `packages/business/src/index.ts` if barrel changes needed
- NEW `apps/builder/src/app/api/internal/sysbrazo/users/route.ts`
- REMOVE `apps/builder/src/app/auth/sign-up/page.tsx`, `apps/builder/src/features/auth/sign-up.tsx`, `apps/builder/src/features/auth/components/email-password-sign-up.tsx` (+ any CTA links in sign-in)
- EDIT `.env.example`
- NEW `docs/context/auth/sysbrazo-user-sync.md`
- NEW `apps/builder/__tests__/sysbrazo-users-sync-route.test.ts` (+ optional business test)
