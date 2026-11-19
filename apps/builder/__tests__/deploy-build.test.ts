// @vitest-environment node
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const deployScript = readFileSync(
  new URL("../../../scripts/deployment/deploy.sh", import.meta.url),
  "utf8",
)
const dockerfile = readFileSync(
  new URL("../docker/Dockerfile", import.meta.url),
  "utf8",
)

describe("builder deploy configuration", () => {
  it("gives the Docker compiler an overridable 8 GiB heap", () => {
    expect(dockerfile).toContain("ARG NEXT_BUILD_HEAP=8192")
    expect(dockerfile).toContain("ENV NEXT_BUILD_HEAP=$NEXT_BUILD_HEAP")
    expect(dockerfile).toContain("--filter=builder -- --webpack")
    const releaseStage = dockerfile.split("FROM base AS release")[1]
    expect(releaseStage).toBeDefined()
    expect(releaseStage).not.toContain("NEXT_BUILD_HEAP")
  })

  it("has valid Bash syntax without executing a deployment", () => {
    const result = spawnSync("bash", ["-n"], {
      input: deployScript,
      encoding: "utf8",
    })

    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(result.stderr).toBe("")
  })

  it("does not execute storage service names while preparing the SSH command", () => {
    const start = deployScript.indexOf("\nssh -J ")
    const end = deployScript.indexOf('\necho "Deploy completed', start)
    expect(start).toBeGreaterThan(-1)
    expect(end).toBeGreaterThan(start)

    // Run only argument expansion; ssh is a local stub and never connects.
    const result = spawnSync(
      "bash",
      [
        "-c",
        `set -eu
ssh() { printf '%s\\n' "$@"; }
filesystem() { echo 'unexpected filesystem execution' >&2; return 1; }
filesystem-init() { echo 'unexpected filesystem-init execution' >&2; return 1; }
${deployScript.slice(start, end)}`,
      ],
      {
        encoding: "utf8",
        env: {
          NODE_ENV: "test",
          PATH: process.env.PATH,
          SSH_USER: "test-user",
          BASTION: "bastion.invalid",
          SERVER: "server.invalid",
          WORKSPACE: "/isolated/test-workspace",
          SECRET_NAME: "test/unused-secret",
          COMPOSE_FILES: "-f docker-compose.yml -f docker-compose.apps.yml",
        },
      },
    )

    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(result.stderr).toBe("")
    expect(result.stdout).toContain(
      "--no-deps filesystem filesystem-init builder",
    )
    expect(result.stdout).toContain("cd /isolated/test-workspace")
  })
})
