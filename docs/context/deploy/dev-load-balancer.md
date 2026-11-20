# Dev load balancer ingress

## Confirmed topology

Cloudflare -> HTTPS load balancer -> HTTP port 80 on the server -> Caddy -> builder:3000.

The target group's health check uses HTTP `GET /`. AWS ALB sends
`User-Agent: ELB-HealthChecker/2.0` and the target's private IP in `Host`.

## Repository configuration

`docker-compose.dev.yml` sets `CADDY_SITE_ADDRESS=:80` and publishes only port 80
for Caddy. The shared `Caddyfile` keeps its hostname/automatic-HTTPS default when
the variable is absent, so the production override is unchanged.

Caddy rewrites only the ALB's `GET /` probe to the builder's existing
`/api/health`. It does not return a synthetic 200: an unavailable builder fails
the probe. Browser requests to `/` keep the normal application behavior.
Maintenance returns 503 for user traffic while the probe continues checking the
builder. This endpoint is liveness only; it does not check database or Redis.

The public scheme is HTTPS even though the final hop is HTTP. Every upstream
receives `X-Forwarded-Proto: https`; Caddy removes inbound `Forwarded` because the
application reads that header before `X-Forwarded-Proto`. Storage keeps its
original bucket path and Host, and `/ws/*` still reaches the builder's existing
realtime rewrite.

## Infrastructure requirements and pending audit trust

- The server's port 80 must accept traffic only from the load balancer's security
  group. HTTPS and public HTTP-to-HTTPS redirects belong at the upstream ingress.
- The load balancer must forward the public Host. Builder port 3123 must remain
  private; it bypasses Caddy's header filtering.
- The load balancer security group must enforce the intended Cloudflare ingress
  boundary before Cloudflare headers can be trusted through it.
- The existing Cloudflare peer-IP filter remains fail-closed. An ALB private IP
  is not a Cloudflare peer, so Caddy strips `CF-Connecting-IP` and `CF-IPCountry`.
  Login audit IP/country therefore remain unknown through the ALB until its
  trusted source ranges and Cloudflare-only ingress are confirmed. This change
  does not trust all private networks or enable caller-provided audit headers.

## Verification

The regression contract is in
`apps/builder/__tests__/caddy-load-balancer.test.ts`. Local runtime checks should
use disposable Caddy instances and fake builder/storage upstreams, without
connecting to application databases or starting the real stack.

After a separately authorized deployment, check from the server:

```bash
curl -i -H 'Host: 10.0.0.10' -A 'ELB-HealthChecker/2.0' http://127.0.0.1/
```

Expect 200 from the builder health endpoint. Then check the full ingress:

```bash
curl -i --max-redirs 0 https://dev-chatbotx.fibrazo.com.co/api/health
```

Expect 200 without a redirect. A browser's `/` may redirect once to HTTPS
`/auth/sign-in`; it must not redirect back to the same URL indefinitely.

The existing deployment smoke test checks builder port 3123 directly. It does
not prove that the load balancer or public domain works.
