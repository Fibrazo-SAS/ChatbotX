# Context

## Changes

- Docker selects Webpack instead of Turbopack for the builder image.
- Next enables Webpack's build worker and memory optimizations.
- Build arguments default to a 4096 MB JavaScript heap and two Rayon threads.
- Turbo explicitly passes both resource settings to the build task.
- The wrapper accepts only `--webpack`; all other arguments fail before spawn.
- Local Turbopack builds and the runtime image environment remain unchanged.

## Verification

- `pnpm lint`: failed on six pre-existing diagnostics in `nav-main.tsx`,
  `workspace-sidebar-provider.tsx`, and `chat-layout.tsx` from merge #74.
  No source changes to these components are included in this hotfix.
- Targeted Ultracite check on the four changed JavaScript/TypeScript/JSON files: passed.
- Turbo dry run: confirmed `--webpack` reaches `builder#build` and resource
  settings are explicitly declared in `passThroughEnv`.
- `pnpm --filter builder check-types`: passed.
- Focused wrapper tests: 7 passed. Wrapper coverage: 100% statements, branches,
  functions, and lines; repository thresholds were not disabled.
- Installed Next CLI help: confirmed `next build --webpack` is supported.
- `docker build --check -f apps/builder/docker/Dockerfile .`: parsed the file,
  then exited 1 for two pre-existing `SecretsUsedInArgOrEnv` warnings on build-only
  Better Auth placeholders. No new Dockerfile check warnings were reported.
- No full image build was attempted on this workstation: it had about 2.4 GiB
  available RAM and already used about 13 GiB of swap before validation.

## Limitations and next steps

The provided SIGKILL logs do not establish kernel OOM. This is a mitigation
using Next's documented lower-memory Webpack options, not a measured reduction
on the deploy host. The target image build and smoke test remain required.
The pre-existing lint errors also need resolution before the quality gate is green.

No server access, migration, seed, container lifecycle changes, or deploy were run.
The user-authorized Git scope is creating, committing, and pushing
`hotfix/builder-deploy-sigkill` to `fibrazo-chat-private`; no merge or deployment.

## Review

A read-only subagent review flagged unrestricted argument forwarding through
`shell: true`. The wrapper now allowlists `--webpack`, with a regression test
that rejects shell metacharacters. The shell behavior is retained for Windows
compatibility; no arbitrary build options are accepted. Re-review confirmed
that the blocker was resolved and found no additional blockers by inspection.

## Files

- `apps/builder/docker/Dockerfile`
- `apps/builder/next.config.ts`
- `apps/builder/scripts/build-builder.mjs`
- `apps/builder/__tests__/build-builder.test.ts`
- `turbo.json`
- `docs/context/deployment/builder-build.md`
- `spec/hotfix/builder-deploy-sigkill/{spec,plan,task,context}.md`
