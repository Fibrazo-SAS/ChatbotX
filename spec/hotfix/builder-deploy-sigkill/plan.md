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
