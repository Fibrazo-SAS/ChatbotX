# Builder image builds

## Devel SIGKILL hotfix (2026-11-19)

Deploy Devel run #81 for `6b75a2410` exited while `next build` was compiling
with Turbopack. The supplied logs show SIGKILL at approximately 75 and 153
seconds in separate attempts. They do not contain a compiler error or prove
that the kernel OOM killer caused the termination.

The Docker build now selects `--webpack`. Next's `webpackBuildWorker` and
`webpackMemoryOptimizations` reduce the compiler's memory pressure. The
Docker defaults are an 8192 MB JavaScript heap and two Rayon threads, passed
through Turbo's strict environment filter. The heap is not a total-process
or total-build memory limit.

Local builds still use Next's default Turbopack bundler. Docker-only resource
settings do not reach the release stage, which starts from a fresh base image.
No service, migration, seed, or deployment is run by this hotfix.

## Build arguments

```bash
docker build -f apps/builder/docker/Dockerfile \
  --build-arg NEXT_BUILD_HEAP=8192 \
  --build-arg RAYON_NUM_THREADS=2 \
  -t chatbotx-builder:hotfix-check .
```

The build wrapper accepts only the optional `--webpack` argument;
`pnpm --filter builder build --webpack` can also select Webpack explicitly.
Other arguments are rejected before spawning a shell. The wrapper continues
to load the root dotenv file and propagates unsuccessful builds as nonzero exits.

## Validation and follow-up

Wrapper tests cover local defaults, Docker arguments, resource overrides,
successful exits, nonzero exits, signals, and spawn errors. Coverage is scoped
to the changed build wrapper without relaxing the repository's 80% thresholds.
See `spec/hotfix/builder-deploy-sigkill/context.md` for executed checks.

A successful local artifact from an earlier build is not proof that this
revision builds cleanly. The hotfix still needs an image build on the target
environment before the deploy failure can be declared resolved.

## Follow-up: confirmed heap exhaustion

The complete log for run #82 shows `Reached heap limit` and `JavaScript heap
out of memory`. Full GC retained about 4079 MB under the 4096 MB heap limit.
The Docker heap default was increased to 8192 MB; this is a compiler budget,
not a guarantee that the host has that much free memory. Leave headroom for
native allocations and the rest of the system. Local defaults and runtime
container memory limits are unchanged.

The same log shows `filesystem: command not found` and `filesystem-init:
command not found` on the runner. Backticks in comments inside the double-quoted
SSH command were interpreted as local command substitutions. Removing those
backticks prevents the unintended execution without changing the remote commands.
A regression test expands the command with a local SSH stub and never connects
to a server or executes the remote deployment body.

## Follow-up: native canvas externalization

Run #83 failed because Webpack parsed the ELF binary
`@napi-rs/canvas-linux-x64-gnu/skia.linux-x64-gnu.node` as JavaScript.
`serverExternalPackages` already listed `@napi-rs/canvas`, but the builder
did not declare it directly. With pnpm's isolated dependencies, it resolved
from business and not from the app root. Next's `resolveExternal` rejects
externalization when those resolutions differ or the root resolution fails.

The builder now declares `@napi-rs/canvas` at the already-installed version
`1.0.6`, matching business. No native-file loader or additional externalization
override is needed. Regression tests check identical package resolution,
Next's actual external resolver, and native PNG rendering.

An isolated Next/Webpack route reproduces the transitive-import layout with a
small renderer package. Before the dependency declaration, it reproduced the
same `.node` parse failure. Its post-fix build and runtime checks are recorded
in the hotfix context, separately from the still-required full builder image build.

If SIGKILL recurs, inspect the deploy host's kernel journal and available
RAM/swap before changing budgets:

```bash
sudo journalctl -k --since "today" --no-pager |
  grep -Ei 'out of memory|oom|killed process'
free -h
swapon --show
```
