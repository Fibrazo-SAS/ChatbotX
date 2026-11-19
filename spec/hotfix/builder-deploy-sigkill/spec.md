# Builder deploy SIGKILL

## Problem

Deploy Devel run #81 for `6b75a2410` was terminated during the Turbopack
compilation in the builder Docker image. The supplied logs show SIGKILL,
not a compiler diagnostic. Memory exhaustion is suspected, not confirmed
without the deploy host's kernel logs.

## Acceptance criteria

- Docker uses Webpack with Next's memory optimizations and build worker.
- The build heap and native thread count have explicit, overridable budgets.
- Local builds keep their current default bundler.
- The wrapper forwards build arguments and propagates build failures.
- No server access, deploy, database operations, or unrelated changes.

## Rules and approval

Use `testing-workflow`, `turborepo-workflow`, and `human-writing`.
The user approved the hotfix, branch creation, commit, and push on 2026-11-19.
Production actions and merging are outside this approval.

## Documentation

Update `docs/context/deployment/builder-build.md` with verification and limitations.

## Follow-up: run #82

The full log confirms JavaScript heap exhaustion at the 4096 MB limit. Increase
only the Docker compiler budget to 8192 MB, preserving build-argument overrides
and local/runtime defaults. Also remove backticks in the remote SSH command's
comments, which execute filesystem service names on the local runner.
Continue the already-authorized hotfix with a new branch from current main;
no merge or deploy is included.

## Follow-up: run #83

Webpack tried to parse canvas's native ELF binding. The external package list
was already correct, but pnpm could not resolve canvas from the builder root.
Declare the existing `1.0.6` dependency directly in builder and retain the
existing externalization policy. Verify the real Next/Webpack path, package
version identity, native PNG rendering, and output tracing without deploying.
