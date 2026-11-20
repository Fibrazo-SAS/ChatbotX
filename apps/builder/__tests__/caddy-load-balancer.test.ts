// @vitest-environment node
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const caddyfile = readFileSync(
  new URL("../../../Caddyfile", import.meta.url),
  "utf8",
)
const devCompose = readFileSync(
  new URL("../../../docker-compose.dev.yml", import.meta.url),
  "utf8",
)
const prodCompose = readFileSync(
  new URL("../../../docker-compose.prod.yml", import.meta.url),
  "utf8",
)

describe("Caddy behind the dev HTTPS load balancer", () => {
  it("serves HTTP on port 80 in dev without changing the direct TLS default", () => {
    expect(devCompose).toContain("CADDY_SITE_ADDRESS=:80")
    expect(devCompose).toContain('"80:80"')
    expect(devCompose).not.toContain('"443:443"')
    expect(prodCompose).not.toContain("CADDY_SITE_ADDRESS")
    expect(prodCompose).toContain('"443:443"')
    expect(caddyfile).toContain(
      "{$CADDY_SITE_ADDRESS:dev-chatbotx.fibrazo.com.co}",
    )
  })

  it("rewrites only the ALB root probe to the builder health endpoint", () => {
    const healthRoute = caddyfile
      .split("\n\t@lb_health {")[1]
      ?.split("\n\thandle {")[0]

    expect(healthRoute).toBeDefined()
    expect(healthRoute).toContain("method GET")
    expect(healthRoute).toContain("path /")
    expect(healthRoute).toContain("header User-Agent ELB-HealthChecker/2.0")
    expect(healthRoute).toContain("rewrite * /api/health")
    expect(healthRoute).toContain("reverse_proxy builder:3000")
    expect(healthRoute).not.toContain("respond")
  })

  it("sets the HTTPS public scheme for every upstream and removes Forwarded", () => {
    expect(caddyfile).toContain("request_header -Forwarded")
    expect(caddyfile.match(/reverse_proxy /g)).toHaveLength(3)
    expect(caddyfile.match(/header_up X-Forwarded-Proto https/g)).toHaveLength(
      3,
    )
  })

  it("retains maintenance, storage routing and Cloudflare header filtering", () => {
    expect(caddyfile).toContain("@maint file {")
    expect(caddyfile).toContain("root /srv")
    expect(caddyfile).toContain("try_files .maintenance")
    expect(caddyfile).toContain("respond @maint")
    expect(caddyfile).toContain("handle /chatbotx/*")
    expect(caddyfile).toContain("reverse_proxy filesystem:9000")
    expect(caddyfile).toContain("header_up Host {host}")
    expect(caddyfile).toContain(
      "request_header @not_cloudflare -CF-Connecting-IP",
    )
    expect(caddyfile).toContain("request_header @not_cloudflare -CF-IPCountry")
  })
})
