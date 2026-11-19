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
