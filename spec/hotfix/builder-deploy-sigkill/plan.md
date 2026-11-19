# Plan

Approved scope: prepare and push a hotfix for the builder image build failure.

1. Accept and forward only `--webpack` in `apps/builder/scripts/build-builder.mjs`.
2. Select `--webpack` only in `apps/builder/docker/Dockerfile`; use a 4096 MB
   JavaScript heap and two Rayon threads, overridable through build arguments.
3. Enable `webpackBuildWorker` and `webpackMemoryOptimizations` in Next config.
4. Pass resource settings through Turbo's strict environment filter.
5. Test argument forwarding, heap selection, and process exit behavior; run lint
   and builder type checks. Attempt an isolated image build if local resources allow.
6. Record results and push `hotfix/builder-deploy-sigkill` to `fibrazo-chat-private`.

Risk: medium. The Docker bundler changes; local Turbopack behavior stays unchanged.
This is a memory-pressure mitigation, not proof of the original SIGKILL's cause.
Do not merge or trigger deployment as part of this task.

## Follow-up after run #82

1. Set Docker's default NEXT_BUILD_HEAP to 8192 after the confirmed 4096 MB OOM.
2. Remove backticks from the storage comments in `scripts/deployment/deploy.sh`.
3. Test Docker budget propagation and expand the SSH command against local
   stubs, without rsync, network access, service changes, or remote execution.
4. Run checks, document their results, and push
   `hotfix/builder-heap-and-deploy-quoting` to the private remote.

The larger heap may increase peak RAM. A complete image build remains necessary
to establish that this budget is sufficient; passing wrapper tests is not that proof.

## Follow-up after run #83

1. Reproduce the `.node` parse error with a small Next/Webpack route importing
   canvas through a nested renderer package.
2. Add `@napi-rs/canvas@1.0.6` to builder, matching the version business resolves;
   update only the builder lockfile importer.
3. Rebuild the isolated route, render a PNG through its compiled handler, and
   check native binary tracing. Add regression tests for Next's external resolver.
4. Run checks and push `hotfix/builder-native-canvas-external` to the private remote.

The small route build validates this bundling failure specifically. It does
not replace the full application image build or authorize server operations.
