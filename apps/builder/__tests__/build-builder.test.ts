// @vitest-environment node
import { EventEmitter } from "node:events"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ spawn: vi.fn() }))

vi.mock("node:child_process", () => ({ spawn: mocks.spawn }))

describe("builder build entrypoint", () => {
  let child: EventEmitter
  const originalArgv = process.argv

  beforeEach(() => {
    vi.resetModules()
    child = new EventEmitter()
    mocks.spawn.mockReset()
    mocks.spawn.mockReturnValue(child)
    process.argv = ["node", "build-builder.mjs"]
    vi.stubEnv("NEXT_BUILD_HEAP", undefined)
    vi.stubEnv("NODE_OPTIONS", "")
    vi.stubEnv("SKIP_ENV_CHECK", "")
    vi.stubEnv("RAYON_NUM_THREADS", undefined)
    vi.spyOn(process, "exit").mockImplementation((() => undefined) as never)
    vi.spyOn(console, "log").mockImplementation(() => undefined)
    vi.spyOn(console, "error").mockImplementation(() => undefined)
  })

  afterEach(() => {
    process.argv = originalArgv
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it("keeps the default local bundler and a 4096 MB heap", async () => {
    await import("../scripts/build-builder.mjs")

    expect(mocks.spawn).toHaveBeenCalledWith(
      "pnpm",
      ["exec", "dotenv", "-e", "../../.env", "--", "next", "build"],
      expect.objectContaining({
        env: expect.objectContaining({
          NODE_OPTIONS: "--max-old-space-size=4096",
          SKIP_ENV_CHECK: "true",
        }),
      }),
    )
  })

  it("forwards the Docker webpack option and memory budget", async () => {
    process.argv.push("--webpack")
    vi.stubEnv("NEXT_BUILD_HEAP", "3072")
    vi.stubEnv("RAYON_NUM_THREADS", "2")

    await import("../scripts/build-builder.mjs")

    expect(mocks.spawn).toHaveBeenCalledWith(
      "pnpm",
      [
        "exec",
        "dotenv",
        "-e",
        "../../.env",
        "--",
        "next",
        "build",
        "--webpack",
      ],
      expect.objectContaining({
        env: expect.objectContaining({
          NODE_OPTIONS: "--max-old-space-size=3072",
          RAYON_NUM_THREADS: "2",
        }),
      }),
    )
  })

  it("propagates a successful build", async () => {
    await import("../scripts/build-builder.mjs")
    child.emit("exit", 0)
    expect(process.exit).toHaveBeenCalledWith(0)
  })

  it("rejects shell metacharacters before starting a child process", async () => {
    process.argv.push("--webpack; echo unsafe")

    await expect(import("../scripts/build-builder.mjs")).rejects.toThrow(
      "Only --webpack is supported",
    )
    expect(mocks.spawn).not.toHaveBeenCalled()
  })

  it("propagates a failed build", async () => {
    await import("../scripts/build-builder.mjs")
    child.emit("exit", 137)
    expect(process.exit).toHaveBeenCalledWith(137)
  })

  it("fails when the child is terminated by a signal", async () => {
    await import("../scripts/build-builder.mjs")
    child.emit("exit", null, "SIGKILL")
    expect(process.exit).toHaveBeenCalledWith(1)
  })

  it("fails when the build command cannot start", async () => {
    await import("../scripts/build-builder.mjs")
    child.emit("error", new Error("spawn failed"))
    expect(process.exit).toHaveBeenCalledWith(1)
  })
})
