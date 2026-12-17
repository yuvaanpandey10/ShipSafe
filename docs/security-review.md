# ShipSafe implementation security review

**Review date:** 2026-12-17  
**Scope:** Repository implementation and checked-in configuration on `main` at `77b40b4eeb99d6b991cfcd355757c36783af50e9`, with local regression-test evidence supplied by the maintainer on 2026-12-17.  
**Review type:** Code/configuration review for deployment documentation. This is not an independent penetration test, external audit, dependency audit, or production certification.

## 1. Executive assessment

ShipSafe has meaningful application-level security controls: GitHub credentials remain server-side, stored access tokens are encrypted with AES-256-GCM, opaque sessions are stored as hashes, OAuth state is checked, repository/release access is owner-scoped, and publishing requires explicit confirmation plus fresh server-side validation.

M7.1 has implemented cookie-write Origin/Referer validation, per-user limits for selected expensive authenticated operations, versioned token encryption with an operator-run bounded rotation command, and bounded single-instance graceful shutdown/drain. These controls have automated tests, but key rotation still requires an operator to provision and retain keys and execute/verify the migration procedure.

The repository does not establish a production hosting environment or complete production operations controls. Several deployment and operational limitations remain. **This review does not approve ShipSafe as a production-ready hosted service.**

The documented deployment baseline is one API instance, PostgreSQL, and a same-origin HTTPS reverse proxy. Multi-instance operation is not supported by the current process-local rate limiters, cache, and drain coordination.

## 2. Controls verified in the implementation

| Area                   | Observed implementation                                                                                                                                                    | Assessment                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| OAuth state            | Random state is stored in a short-lived HTTP-only cookie and checked against the callback value before exchanging the authorization code.                                  | Implemented                                                                       |
| OAuth scope            | OAuth requests `public_repo`.                                                                                                                                              | Public-repository MVP only; scope is not fine-grained                             |
| Token storage          | GitHub access tokens use AES-256-GCM with versioned key IDs, legacy v1 read support, and user-specific authenticated context.                                              | Implemented                                                                       |
| Token key rotation     | Operator-run bounded batch command uses conditional updates, supports repeatable verification, and reports aggregate counts only.                                          | Implemented; operator execution and key retention remain operational tasks        |
| Session storage        | Random opaque session token; only SHA-256 hash stored in PostgreSQL; seven-day expiry.                                                                                     | Implemented                                                                       |
| Session cookie         | HTTP-only, SameSite=Lax; Secure enabled in production.                                                                                                                     | Implemented                                                                       |
| CSRF origin validation | Cookie-authenticated unsafe requests under `/api` and logout require the configured Origin, or same-origin Referer fallback.                                               | Implemented; defense in depth, not token-based                                    |
| Browser exposure       | API responses explicitly select allowlisted user and release fields; access tokens are not returned to the browser.                                                        | Implemented                                                                       |
| Request validation     | Zod validates configuration, request inputs, and selected provider responses.                                                                                              | Implemented                                                                       |
| HTTP headers           | Helmet is enabled; Express `x-powered-by` is disabled.                                                                                                                     | Implemented                                                                       |
| Proxy trust            | `TRUST_PROXY_HOPS` is bounded and defaults to zero.                                                                                                                        | Implemented; deployment must configure the exact hop count                        |
| Error handling         | Public errors avoid raw provider messages; unhandled request errors log an error class rather than a raw message.                                                          | Implemented                                                                       |
| Data ownership         | Release queries include the authenticated owner; the composite database relation constrains releases to repositories owned by the same user.                               | Implemented                                                                       |
| Publish authorization  | Publish uses a saved release intent, explicit confirmation, warning acknowledgments, fresh readiness checks, and current GitHub identity/permission checks.                | Implemented                                                                       |
| Publish recovery       | Lifecycle transitions use compare-and-set behavior; conflicting tags/releases are not intentionally overwritten or retargeted.                                             | Implemented                                                                       |
| Graceful shutdown      | SIGTERM/SIGINT use an idempotent 30-second drain; requests and publishing operations are tracked, the session purge scheduler is awaited, and Prisma cleanup is attempted. | Implemented for a single process; deployment termination grace must be configured |
| CI permissions         | The checked-in CI workflow declares read-only repository contents permission.                                                                                              | Implemented for this workflow                                                     |

These controls reduce risk but do not eliminate deployment, provider, account, or operational risk.

## 3. Findings and limitations

### S1 — Medium: encryption key rotation requires operator execution

The application supports v2 AES-256-GCM ciphertexts with authenticated key IDs, explicit legacy v1 decryption, a bounded keyring, and an operator-run bounded-batch re-encryption command. The command uses compare-and-set updates, stops on decryption failures, is repeatable, and reports aggregate counts only.

The application does not provision keys, schedule rotations, or manage secret-manager retention. A database backup without the corresponding encryption key set cannot restore decryptable GitHub credentials.

**Required operational control:** provision keys through a secret manager, back up keys separately from database backups, execute the documented rotation and second-pass verification procedure, and retain old keys for the rollback/backup retention period. Never replace or remove a key without a verified migration plan.

### S2 — High: deployment is not multi-instance safe

The authentication rate limiter, authenticated API rate limiter, and GitHub repository read cache are process-local. Session cleanup and graceful-shutdown coordination are also process-local. There is no shared rate-limit store or distributed drain protocol.

**Required deployment constraint:** use one API instance. Before horizontal scaling, implement a shared rate-limit store and a deliberate cache, scheduler, and deployment-drain strategy, then test concurrent behavior.

### S3 — Medium: CSRF Origin validation is implemented; token-based CSRF is not

Cookie-authenticated state-changing requests under `/api` and `POST /auth/logout` are checked against the normalized origin of the configured `webBaseUrl`. A serialized `Origin` header takes precedence; when it is absent, a parseable `Referer` with the same origin is accepted. Missing, malformed, `null`, and untrusted origins are rejected with a 403 response. Safe methods are not subject to this check, and requests without a session cookie continue to the normal authentication behavior.

The GitHub OAuth callback remains a GET provider redirect and retains its independent single-use OAuth state-cookie validation. This is an Origin/Referer-based defense-in-depth control, not a synchronizer-token implementation; deployment should continue to use HTTPS, SameSite cookies, and same-origin routing.

**Operational requirement:** keep `webBaseUrl` set to the exact browser origin used by the deployed web application. Re-run the CSRF regression tests whenever authentication, routing, or cookie behavior changes.

### S4 — Medium: rate limiting is process-local and endpoint-selective

The in-memory authentication rate limiter applies to `/auth` routes. A separate authenticated limiter uses the validated server-side user ID and defaults to 60 requests per 15 minutes across repository listing, commit analysis, readiness checks, and release publishing. It returns a safe 429 response and standard rate-limit headers. Lightweight API endpoints are not charged against this bucket.

Both limiters use process-local storage. Counters reset when the API process restarts and are not coordinated across instances.

**Required before multi-instance deployment or broad public exposure:** select and operate a shared rate-limit store, review endpoint-specific limits against real traffic, and test legitimate retry behavior against those limits.

### S5 — Medium: health checks do not establish database readiness

`GET /health` returns process status and reports draining during shutdown. It does not query PostgreSQL or GitHub. A healthy response is not proof that the application can authenticate users or publish releases.

**Required operational control:** monitor PostgreSQL independently and run deployment smoke tests that verify database access and authentication. A dedicated readiness check may be added in a future implementation.

### S6 — Medium: no built-in operational telemetry or backup automation

The repository does not configure metrics, tracing, alert delivery, a backup schedule, point-in-time recovery, or restore verification.

**Required operational control:** configure host/database monitoring, backup retention, access-controlled logs, alerting, and periodic restore drills before production use.

### S7 — Informational: graceful shutdown is implemented but requires host configuration and verification

The API handles SIGTERM/SIGINT through one idempotent shutdown path. It stops admitting new application work, closes idle connections, waits for active HTTP responses and tracked publishing operations, stops and awaits the session-purge scheduler, then disconnects Prisma. The application deadline is 30 seconds; the host should allow at least 40 seconds before force termination.

The drain is process-local and does not coordinate multiple API instances. A publish still in progress at the hard deadline has an uncertain external outcome and must be reconciled against saved release state and GitHub tag/Release state before retrying.

**Required operational control:** configure the host termination grace period and traffic drain, then perform the documented controlled shutdown test in a dedicated GitHub test repository.

### S8 — Informational: OAuth permission model is coarse

The OAuth App requests `public_repo`. This is not a GitHub App installation with fine-grained repository permissions. Private repository support is not implemented.

**Required before expanding scope:** evaluate a GitHub App permission model and review all write permissions before adding private repositories or broader GitHub capabilities.

### S9 — Informational: one database URL is used for runtime and migrations

The application configuration has one `DATABASE_URL`; it does not define separate runtime and migration credentials.

**Required before production hardening:** consider separate least-privilege runtime and migration database roles and configuration.

### S10 — Informational: no production deployment artifact is checked in

There is no checked-in Dockerfile, production reverse-proxy configuration, infrastructure-as-code deployment, or provider-specific hosting configuration.

**Required before launch:** select a host, provision secrets and database, configure HTTPS and same-origin routing, verify backups and alerts, and perform deployment smoke tests.

## 4. Security checklist

| Checklist item                                   | Result                                                                                                                                                       |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Least-privilege GitHub permission scope          | Partial: `public_repo` only; OAuth App scope is not fine-grained                                                                                             |
| OAuth callback and state validation              | Implemented; production callback configuration remains operator responsibility                                                                               |
| Session cookie and session storage               | Implemented; explicit CSRF Origin protection is enforced for cookie-authenticated writes                                                                     |
| CSRF/origin policy                               | Implemented for cookie-authenticated API writes and logout; no synchronizer token                                                                            |
| CORS                                             | No CORS middleware is configured; keep deployment same-origin                                                                                                |
| Rate limiting                                    | Partial; auth per-IP and selected expensive API routes per-user; process-local                                                                               |
| Multi-instance behavior                          | Not supported                                                                                                                                                |
| Encryption key lifecycle and rotation            | Implemented; operator-run rotation, verification, and key retention are required                                                                             |
| Backup/key recovery                              | Operational procedure documented; no automated backup/key recovery system                                                                                    |
| Graceful shutdown                                | Implemented and tested for a single process; host drain and termination grace remain operator responsibilities                                               |
| Owner-scoped data access                         | Implemented in release queries and reinforced by composite database relation                                                                                 |
| Release idempotency and partial-failure recovery | Implemented and covered by service/API tests                                                                                                                 |
| Secret-safe error handling                       | Implemented in configuration and HTTP error paths; operators must still protect logs                                                                         |
| Monitoring and incident response                 | Must be provided by the deployment operator                                                                                                                  |
| Dependency audit and penetration test            | Workspace audit on 2026-12-17 found no known vulnerabilities; maintainer confirmed no open Dependabot alerts; no independent penetration test is established |

## 5. Dependency audit evidence

The committed workspace lockfile was audited on 2026-12-17 against the current main baseline:

- Command: `pnpm audit --audit-level=low` (workspace lockfile, including production, development, and transitive dependencies).
- Result: **No known vulnerabilities found.**
- Audited main baseline: `77b40b4eeb99d6b991cfcd355757c36783af50e9`.
- CI evidence: [main Verify run #248](https://github.com/yuvaanpandey10/ShipSafe/actions/runs/50042184919) passed all jobs, including the dependency audit, formatting, lint, Prisma generation and validation, typecheck, build, tests, core-domain coverage, and browser E2E.
- The maintainer checked the repository's GitHub Security → Dependabot alerts page on 2026-12-17 and reported **no open alerts**. This is a maintainer-observed repository status, separate from the package-manager audit.
- `pnpm why effect -r` reported exactly one installed version, `effect@3.22.1`, under `@prisma/config@7.10.1` / `prisma@7.10.1`; no `effect@3.20.0` was present in the effective dependency tree.
- The maintainer ran `pnpm --filter api test` on 2026-12-17: **39 test files and 443 tests passed, with zero failures**. The output included CSRF origin validation (6 tests), rate-limit tests, token cipher (21 tests), key-rotation script (5 tests), drain-controller (4 tests), and graceful-shutdown handler (6 tests). The run emitted non-fatal Express deprecation warnings from the auth-routes test path; they did not fail the suite.

This is repeatable registry-advisory and repository-alert evidence, not an independent penetration test, external security audit, or security certification. No claim is made that production deployment gates have been satisfied.

## 6. Pre-deployment gates

Do not represent the service as production-ready until the following are completed and verified:

- [x] Implement and test explicit Origin/CSRF protection for cookie-authenticated writes (PR #97 merged; PR verification passed).
- [x] Define and test per-user abuse limits for expensive authenticated API operations (PR #99 merged; post-merge CI evidence should be retained with release verification).
- [ ] Define a shared rate-limit store and scaling-safe strategy before multi-instance deployment.
- [x] Implement a safe encryption-key rotation procedure with versioned key IDs, bounded re-encryption, and compare-and-set updates (PR #102 merged; operator execution and verification remain deployment tasks).
- [x] Implement graceful shutdown and deployment draining (PR #104 merged; merge-commit CI passed; host configuration and a real termination drill remain).
- [ ] Provision a production host and verify same-origin HTTPS routing.
- [ ] Provision PostgreSQL backups and complete a restore drill.
- [ ] Configure external monitoring and alert delivery.
- [x] Run the full workspace dependency audit and review Dependabot alerts; no known vulnerabilities or open alerts were reported on 2026-12-17. This does not replace an independent penetration test.
- [ ] Perform a production-like smoke test using a dedicated GitHub test account and repository.
- [ ] Review this document after material authentication, authorization, persistence, or publish-flow changes.

## 7. Review conclusion

The implementation has a sound set of core safeguards for its current public-repository MVP, particularly around credential handling, owner-scoped release data, explicit server-validated publishing, CSRF origin checks, selected authenticated API rate limits, key rotation support, and single-process graceful shutdown.

Material deployment and operations gaps remain: no production host, HTTPS routing, configured backup/restore system, monitoring/alerting, or real-environment smoke test is evidenced here. The rate limiters and drain remain single-process. This review is a transparent record of current controls and gaps, not a security certification. Do not claim private-repository support, multi-instance safety, automated key provisioning/rotation, built-in backup/monitoring, or production readiness until those capabilities are implemented and independently verified.
