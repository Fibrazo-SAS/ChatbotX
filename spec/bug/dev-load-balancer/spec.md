# Specification: dev HTTP ingress behind ALB

## Problem

The user confirmed Cloudflare -> HTTPS ALB -> HTTP server port 80. The public
`/api/health` request returned 308 to itself repeatedly. The existing Caddy site
enabled automatic HTTPS. The ALB screenshot shows an HTTP:80 target group with
one unhealthy instance; its exact health-check failure reason is truncated.

## Acceptance criteria

- Dev Caddy serves HTTP on port 80 without HTTPS redirection.
- ALB `GET /` probes with a private-IP Host check builder `/api/health`.
- Browser `/` keeps normal application behavior and public URLs use HTTPS.
- Storage preserves signed paths and Host; `/ws/*` still reaches builder.
- Maintenance remains available without returning a synthetic healthy response
  when the builder is unavailable.
- Existing audit-header filtering stays fail-closed pending trusted ALB ranges.
- The production override retains the direct-TLS default.

## Skills and constraints

Use `security-review`, `testing-workflow`, `turborepo-workflow`, `human-writing`.
No AWS changes, deployment, real data access, migrations, commit or push.
Documentation: `docs/context/deploy/dev-load-balancer.md` and the ingress audit
runbook.
