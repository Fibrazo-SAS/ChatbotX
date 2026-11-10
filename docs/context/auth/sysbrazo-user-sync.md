# Sysbrazo user sync (ticket 15418)

Internal, server-to-server contract that lets the paired **Sysbrazo** deployment manage platform users in Chat Fibrazo. Sysbrazo is the source of truth; Chat Fibrazo never creates users on its own.

## What it does

| Operation | HTTP effect | Result codes |
|---|---|---|
| `upsert` | Find platform user by email (root tenant) → update `name` / `username` / `phone`. If missing → create **unverified** user + send the single-use, 24 h set-password invitation (ticket 15137 flow). | `created`, `updated` |
| `deactivate` | Set `User.deactivatedAt`; **delete every session row** for the user. The `session.create.before` hook blocks any new login while the flag is set. | `deactivated`, `already_in_state`, `protected_user` |
| `reactivate` | Clear `deactivatedAt`. | `reactivated`, `already_in_state` |

Never touched by the sync: passwords, `emailVerified`, roles, workspace memberships, tenant, sessions of other users, `PLATFORM_ADMIN_EMAIL` account (refused with `409 protected_user` — the reset anchor always keeps access).

## Endpoint

```
POST {BUILDER_URL}/api/internal/sysbrazo/users/sync
Authorization: Bearer $SYSBRAZO_SYNC_TOKEN
Content-Type: application/json

{
  "operation": "upsert" | "deactivate" | "reactivate",
  "user": {
    "name": "Juan Pérez",        // required for upsert
    "username": "jperez",        // optional, ^[A-Za-z0-9._-]{3,64}$
    "email": "juan@fibrazo.com.co",
    "phone": "+573001234567"     // optional, ^\+[1-9]\d{6,14}$
  }
}
```

Responses (all JSON):

| Status | Body | Meaning |
|---|---|---|
| 200 | `{ ok: true, result: "created"\|"updated"\|"deactivated"\|"reactivated"\|"already_in_state" }` | Success |
| 400 | `{ ok: false, error: "schema" }` | Payload invalid |
| 401 | `{ ok: false, error: "unauthorized" }` | Token missing/mismatched (or unset in this deployment) |
| 404 | `{ ok: false, error: "user_not_found" }` | deactivate/reactivate on an unknown email |
| 409 | `{ ok: false, error: "protected_user" }` | Target is the env `PLATFORM_ADMIN_EMAIL` anchor account |
| 500 | `{ ok: false, error: "invite_failed"\|"internal" }` | Invitation could not be sent (account rolled back) or unexpected error |

For `deactivate`, the request may also carry an `actor` object: `name` and `email` are required within it; `occurredAt` (ISO date-time with offset), `ipAddress` (valid IPv4/IPv6), `country` (`co`, `ar`, `unknown`), and `userAgent` are optional. Older clients can omit `actor`. Only a transition returning `deactivated` creates an `AuthAuditLog` entry; retries returning `already_in_state` do not. These origin fields must come from the administrator's original request in Sysbrazo, not from the server-to-server request; updating the Sysbrazo sender is a separate change. See `docs/context/auth/auth-audit.md`.

Internals: invitation mail uses the same `requestPasswordSetup` pipeline as `/admin/users` (branded per platform tenant, single-use 24 h). Re-syncing an existing account never re-sends the invitation. On create-race (concurrent syncs for the same email) the unique tenant index protects consistency and the loser degrades to `updated`.

## Configuration (per deployment, dev/prod pairing)

**Chat Fibrazo** sets `SYSBRAZO_SYNC_TOKEN` (repo root `.env`, seeded empty in `.env.example`). **Sysbrazo** sets, per environment, `CHAT_FIBRAZO_BASE_URL` / `CHAT_FIBRAZO_API_TOKEN` in its own `.env` (materialised from AWS Secrets Manager in dev/prod; empty = sync is a silent no-op; see Sysbrazo docs). Tokens must **differ** between dev and prod and must never be committed.

Recommended rollout is **dev first**: `dev-sysbrazo.fibrazo.com.co` ↔ `dev-chatbotx.fibrazo.com.co`. **Production is blocked by code**: there is no Chat Fibrazo production yet — in `APP_ENV=prod`/`production` the sync is a hard no-op and the Sysbrazo card shows «Próximamente» (even if the env vars were set). The same code path serves prod once it exists; enabling it is an explicit, separate step.

**Local dev pairing** (both apps on one machine): Sysbrazo runs in Docker and cannot reach the host's builder. `bash scripts/start.sh` brings up an ngrok tunnel to the builder and rewrites Sysbrazo's `.env` (`CHAT_FIBRAZO_BASE_URL`) to the tunnel's public URL plus runs `php artisan config:clear`; ngrok free domains rotate on every restart, so re-running the script is what keeps the pairing alive.

## CA-04 note

The public self-service sign-up (`/auth/sign-up`, email+password and social buttons) is removed. The invitation flow remains the only account-creation path, driven by Sysbrazo (or the super-admin invitation in `/admin/users`). Google/social sign-in **must not auto-provision accounts** — that is enforced in ticket #15423 and is a precondition to consider CA-04 fully closed.

## Admin visibility (/admin/users)

Accounts touched by the sync get `User.sysbrazoSyncedAt` stamped on every successful sync. `/admin/users` shows a **Sincronizado con Sysbrazo** badge on those rows; the detail page (`/admin/users/[id]`, platform super admin only) shows the profile, the badge, «Invitación pendiente» when no password was ever set (with a **Reenviar invitación** action that mints a fresh single-use 24h token), and the workspace role + permission editors. Manual `/admin/users` actions never set the column — it means «the Sysbrazo sync touched this account», nothing else.

## Failure map for operators

| Symptom | Likely cause | Action |
|---|---|---|
| Every sync `401` | Token mismatch between deployments (or unset) | Rotate/sync `SYSBRAZO_SYNC_TOKEN` and Sysbrazo `CHAT_FIBRAZO_API_TOKEN` |
| `invite_failed` | SMTP down/misconfigured | Rollback happened; fix SMTP; press the sync button again |
| `user_not_found` | User never created in CF / email changed in Sysbrazo | Re-run `upsert` for that user (creates the account); keep email stable |
| User can't sign in after deactivate | Expected — all sessions were deleted | No action; user must contact Sysbrazo admin to reactivate |

Related: tickets #15417 (auth epic), #15418 (this), #15423 (Google sign-in, no auto-provision).
