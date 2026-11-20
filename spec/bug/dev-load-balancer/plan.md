# Plan: dev HTTP ingress behind ALB

## Approval and scope

The user approved preparing and validating the local Caddy fix, then supplied
the HTTP:80 topology and root health-check requirement. Deployment and AWS
changes are outside this approval.

## Implementation

1. Parameterize the shared Caddy address, retaining the hostname/TLS default.
   Set `:80` only in `docker-compose.dev.yml`; stop publishing dev Caddy 443.
2. Rewrite only `GET /` with the AWS health-check User-Agent to `/api/health`.
   Forward to builder so backend failures remain visible to the ALB.
3. Send the fixed public HTTPS scheme to upstreams and discard inbound
   `Forwarded`, which otherwise takes precedence in application URL helpers.
4. Keep storage and maintenance routing, with an explicit maintenance file root.
   Do not broaden Cloudflare audit-header trust without ALB source evidence.
5. Add builder-owned deployment contract tests and update ingress documentation.

## Risk and verification

Medium risk: changes affect proxy routing and header interpretation. Validate
both address modes, resolve dev/prod Compose without secret values, run isolated
real-Caddy checks against fake upstreams, targeted regression tests, builder
typecheck and root lint. No production TypeScript logic changes, so V8 coverage
does not measure the changed Caddy/YAML configuration.
