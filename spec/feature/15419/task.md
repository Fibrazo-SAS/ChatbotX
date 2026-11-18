# Tasks: authentication audit (#15419)

See [spec.md](./spec.md) for acceptance criteria and [plan.md](./plan.md) for file scope and risks. The user approved implementing the ChatbotX changes together on 2026-11-10. Applying a migration, touching Sysbrazo or infrastructure, and deploying remain separate operations.

- [x] Owner: parent — define the platform-only `AuthAuditLog` schema, permission flags, enums, generated migration and immutable-row triggers; inspect SQL without applying it.
- [x] Owner: parent — add root-tenant recording, combined filters and microsecond-safe cursor pagination in the business service.
- [x] Owner: feature-integration — add root-tenant view/export permission checks and the `/admin/auditoria` route, filters, sidebar entry and permission toggles.
- [x] Owner: feature-integration — add filtered, bounded CSV export through the default worker and platform SMTP, with fresh permission checks.
- [x] Owner: feature-integration — existing auth-flow instrumentation (Better Auth, origin attribution, legacy email magic link).
- [x] Owner: parent — extend the ChatbotX Sysbrazo deactivate receiver for optional original actor metadata and successful-transition recording.
- [x] Owner: parent — full lint, touched-workspace type checks and focused tests passed; migration not applied.
- [ ] Owner: parent — apply migration only after separate approval and test DB trigger and email delivery in development.
- [ ] Owner: feature-integration — extend the Sysbrazo sender only after separate approval in that repository.
- [ ] Owner: parent — verify trusted Cloudflare ingress in development (and production when available) before enabling country/IP attribution.
- [x] Owner: feature-integration (2026-11-18) — origin attribution without a deployment switch: `Caddyfile` deletes `CF-Connecting-IP`/`CF-IPCountry` when the TCP peer is not Cloudflare, the builder reads them directly, validates the IP and keeps it when the country stays `unknown`. Audit console reasons are translated. Procedure: `docs/deploy/auth-audit-origin.md`.
- [ ] Owner: parent — confirm the dev security group accepts `80`/`443` only from Cloudflare ranges and does not expose `3123`, then verify a real login row shows IP and country. Cloudflare Tunnel was evaluated and dismissed (the proxy and security group already provide the boundary).
