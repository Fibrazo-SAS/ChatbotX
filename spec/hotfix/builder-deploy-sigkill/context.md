# Context

## Initial hotfix (PR #75)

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

## Initial limitations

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

## Follow-up after deploy #82

The complete log establishes JavaScript heap exhaustion, replacing the earlier
unknown SIGABRT diagnosis: V8 reported `Reached heap limit` at the configured
4096 MB heap, with about 4079 MB still retained after full GC. This does not
retroactively establish the cause of run #81's external SIGKILL.

The Docker-only compiler heap default is now 8192 MB. The local default stays
4096 MB; runtime image settings and container limits are unchanged. The build
argument remains overridable, and two Rayon threads plus sequential image
builds are preserved. This increases potential compiler RAM use and requires
host headroom; it is not proof that the image now builds successfully.

The runner errors `filesystem: command not found` and `filesystem-init: command
not found` came from backticks in comments inside the double-quoted SSH command.
Removing the backticks fixes argument construction. A regression test uses a
local SSH stub to capture the expanded command and checks that neither storage
name executes locally. It never executes rsync or the remote command body.

Branch: `hotfix/builder-heap-and-deploy-quoting`, based on private main
`6c36a1e92` after PR #75 merged. The original hotfix approval covers this
continuation; no merge, server access, or deployment is included.

Follow-up checks:

- Targeted Ultracite: passed.
- `bash -n scripts/deployment/deploy.sh`: passed; no deployment was executed.
- Builder type check: passed after fixing the new test fixture's NODE_ENV type.
- Focused tests: 10 passed across two files; changed wrapper coverage remains
  100% with unchanged thresholds.
- Turbo dry run: confirmed the Webpack argument and both resource settings.
- Root lint: still fails on the same six pre-existing panel diagnostics.
- Read-only review: no correctness or security blockers found in this follow-up.

A full image build remains unrun because this workstation had about 2.8 GiB available RAM and already
used about 13 GiB swap before the checks. The target image build is still the
acceptance check; unit-test success must not be reported as deploy success.

Additional files in this follow-up:

- `scripts/deployment/deploy.sh`
- `apps/builder/__tests__/deploy-build.test.ts`

## Follow-up after deploy #83

The new failure is Webpack parsing the native canvas `.node` file, not the
earlier heap diagnostic. Canvas was already in `serverExternalPackages`, but
only business declared it. Builder-root `require.resolve` failed while business
resolved `1.0.6`. Inspected Next's `resolveExternal`: a failed or differing
base resolution forces bundling even for a package that should be external.

Declared `@napi-rs/canvas@1.0.6` directly in builder using pnpm offline with
install scripts disabled. Both contexts now resolve the same physical file.
The lockfile change is only three added lines in the builder importer; no
package version was upgraded and no new loader was introduced.

An isolated API-only Next 16.3.0 app using Webpack reproduced the exact ELF
parse failure before the change. It imports a nested renderer with business's
node_modules while resolving externals from builder's node_modules, matching
the failed resolution topology. This fixture uses a 1536 MB heap and one
worker, has no project environment files or database imports, and does not
connect to any services. Generated artifacts live under ignored `.turbo/`.

Post-fix verification:

- The isolated Next/Webpack route compiled successfully and its compiled GET
  handler returned a valid 1x1 PNG. Native canvas files appeared in the route's
  output trace and were copied into the standalone artifact.
- The standalone handler also returned a valid PNG. Both the canvas JavaScript
  module and its native binding resolved physically inside that artifact,
  with explicit checks against fallback to the workstation's dependencies.
- Builder type check: passed.
- Focused tests: 13 passed, including Next's real external resolver and native
  PNG rendering. The existing wrapper retains 100% coverage; thresholds unchanged.
- Targeted Ultracite: passed.
- Root lint: still fails on the same six pre-existing panel diagnostics.
- No native-file loader, config workaround, package upgrade, or unrelated
  lockfile changes were introduced.

No deployment or full builder image build has been run. Branch
`hotfix/builder-native-canvas-external` starts from private main `3ed0555bd`,
after PR #76 merged. This verifies the native dependency failure specifically,
not every phase of the full application build.
