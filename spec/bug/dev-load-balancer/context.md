# Context: dev HTTP ingress behind ALB

## Changes

- `Caddyfile`: configurable listener; ALB-only root probe rewrite; authoritative
  HTTPS scheme; inbound `Forwarded` removal; explicit maintenance file root.
- `docker-compose.dev.yml`: `CADDY_SITE_ADDRESS=:80`; publish Caddy port 80 only.
- `apps/builder/__tests__/caddy-load-balancer.test.ts`: four deployment contracts.
- `docs/context/deploy/dev-load-balancer.md`: topology, verification and boundaries.
- `docs/deploy/auth-audit-origin.md`: mark the former direct-Cloudflare design as
  insufficient for the newly inserted ALB.

## Checks

- Caddy validation passed for HTTP dev and the default hostname/TLS mode.
- Compose resolution passed: dev publishes only 80; production keeps 80/443 and
  does not set the HTTP override. Environment-file values were not printed.
- Fifteen runtime checks passed against disposable Caddy and fake HTTP
  builder/storage upstreams. Covered private-IP root probes, browser HTTPS
  redirects, public health, header spoof filtering, signed storage paths,
  `/ws/*` passthrough, probe matching, maintenance and backend failure responses.
- Seven Vitest tests passed across the new proxy contracts and existing deploy
  build tests.
- `pnpm --filter builder check-types` passed.
- Scoped Ultracite check passed. `pnpm lint` failed on six existing errors in
  `nav-main.tsx`, `workspace-sidebar-provider.tsx` and `chat/chat-layout.tsx`.
  These files were not changed.
- No production TS changed; V8 coverage does not cover Caddy or Compose YAML.

## Findings and remaining work

The first runtime run exposed the old maintenance matcher interpreting
`/srv/.maintenance` relative to the site root. It now explicitly uses root
`/srv` and candidate `.maintenance`; the maintenance checks passed on retry.

The ALB's private source IP still fails the existing Cloudflare peer filter, so
audit IP/country remain unknown through the ALB. Do not trust its Cloudflare
headers until ALB source ranges and Cloudflare-only ingress are confirmed.
Port 80 must be restricted to the ALB security group, and builder 3123 must stay
private.

No real application services, databases, Redis or AWS resources were used for
the runtime tests. No migration or deployment was performed.
The live domain remains unverified after this local fix: deploying the Caddy
configuration requires separate authorization. The HTTP listener override is an
environment change, so merely reloading the old Caddy process is insufficient.

One general subagent performed a read-only review and found no concrete
correctness or security regression. Its pending maintenance retest was completed
by the parent in the fifteen passing runtime checks.

## Publication follow-up

The user subsequently authorized a branch, commit, push and PR preparation with
an unaccented title/body. The target is `Fibrazo-SAS/Fibrazo-ChatbotX`, the private
remote tracked by local `main`. GitHub CLI and API credentials are unavailable;
SSH access to the remote was verified. A prefilled PR creation link can be
provided after pushing the branch. No merge or deployment is authorized.
