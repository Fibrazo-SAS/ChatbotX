# Tasks: dev HTTP ingress behind ALB

Owner: `parent` for all tasks. References: `spec.md` acceptance criteria and
`plan.md` implementation/verification.

- [x] Configure dev HTTP:80 while retaining the direct-TLS default.
- [x] Route ALB root probes to the real builder health endpoint.
- [x] Preserve public HTTPS URLs, storage routing and fail-closed audit headers.
- [x] Correct maintenance file matching and verify probe behavior during maintenance.
- [x] Add regression tests and run isolated Caddy/Compose checks.
- [x] Run builder typecheck, targeted tests and root lint; record existing lint failures.
- [x] Document changes, evidence, limitations and deployment requirements.

Not authorized: deploy to dev, change security groups or configure AWS targets.
