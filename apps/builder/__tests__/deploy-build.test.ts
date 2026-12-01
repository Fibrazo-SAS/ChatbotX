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
const deployWorkflows = [
  readFileSync(
    new URL("../../../.github/workflows/deploy-devel.yml", import.meta.url),
    "utf8",
  ),
  readFileSync(
    new URL(
      "../../../.github/workflows/deploy-production.yml",
      import.meta.url,
    ),
    "utf8",
  ),
]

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
    const start = deployScript.indexOf("\nssh -F ")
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
          SSH_CONFIG: "/tmp/teleport-ssh-config",
          TELEPORT_SSH_HOST: "chatbotx.teleport.invalid",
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

  it("uses the Teleport-generated SSH config instead of a bastion key", () => {
    expect(deployScript).toContain('-e "ssh -F ')
    expect(deployScript).toContain('-o BatchMode=yes"')
    expect(deployScript).not.toContain("ssh -J ")
    expect(deployScript).not.toContain("StrictHostKeyChecking=no")
  })

  it.each(
    deployWorkflows,
  )("authenticates every remote workflow job with Teleport OIDC", (workflow) => {
    expect(workflow).toContain("id-token: write")
    expect(workflow.split("teleport-actions/auth@v2")).toHaveLength(6)
    expect(workflow).not.toContain("SSH_PRIVATE_KEY")
    expect(workflow).not.toContain("init-ssh.sh")
    expect(workflow).toMatch(
      /- name: Enable maintenance\s+env:\s+SSH_CONFIG: \$\{\{ steps\.auth\.outputs\.ssh-config \}\}/,
    )
  })
})
