#!/usr/bin/env node
// Cross-platform build entrypoint for the builder.
//
// Caps the JavaScript heap; native allocations and child workers still need
// additional memory. Without a cap, `next build` can claim 8GB+ and get killed
// or freeze the machine via swap thrash. This replaces the old manual:
//   NODE_OPTIONS="--max-old-space-size=4096" nice -n 19 taskset -c 0-3 ...
// (the heap cap works on Windows too).
//
// Heap override: NEXT_BUILD_HEAP (e.g. "6144"). Runs through dotenv so local
// `.env` vars load exactly like the old inline script did.
// Docker can select --webpack without changing local builds. Only forward this
// known flag: pnpm needs a shell on Windows, so arbitrary argv is unsafe here.
import { spawn } from "node:child_process"

const buildArgs = process.argv.slice(2)
if (buildArgs.some((arg) => arg !== "--webpack")) {
  throw new Error("Only --webpack is supported as a builder build option")
}

const heap = process.env.NEXT_BUILD_HEAP ?? "4096"
process.env.NODE_OPTIONS = `--max-old-space-size=${heap}`
process.env.SKIP_ENV_CHECK = "true"

console.log(
  `[build-builder] next build con heap ${heap}MB (NODE_OPTIONS=${process.env.NODE_OPTIONS})`,
)

const child = spawn(
  "pnpm",
  ["exec", "dotenv", "-e", "../../.env", "--", "next", "build", ...buildArgs],
  { stdio: "inherit", shell: true, env: process.env },
)

child.on("error", (err) => {
  console.error("[build-builder] no se pudo iniciar:", err)
  process.exit(1)
})
child.on("exit", (code) => process.exit(code ?? 1))
