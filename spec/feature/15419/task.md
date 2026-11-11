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
