# ShipSafe implementation security review

**Review date:** 2026-12-16  
**Scope:** Repository implementation and checked-in configuration on `main` at the time of review.  
**Review type:** Code/configuration review for deployment documentation. This is not an independent penetration test, external audit, dependency audit, or production certification.

## 1. Executive assessment

ShipSafe has meaningful application-level security controls: GitHub credentials remain server-side, stored access tokens are encrypted with AES-256-GCM, opaque sessions are stored as hashes, OAuth state is checked, repository/release access is owner-scoped, and publishing requires explicit confirmation plus fresh server-side validation.

However, the repository does not establish a production hosting environment or complete production operations controls. Several security and availability limitations remain. **This review does not approve ShipSafe as a production-ready hosted service.**

The currently documented deployment baseline is one API instance, PostgreSQL, and a same-origin HTTPS reverse proxy. Multi-instance operation is not supported by the current process-local rate limiter and cache.

## 2. Controls verified in the implementation

| Area                   | Observed implementation                                                                                                                                     | Assessment                                                 |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| OAuth state            | Random state is stored in a short-lived HTTP-only cookie and checked against the callback value before exchanging the authorization code.                   | Implemented                                                |
| OAuth scope            | OAuth requests `public_repo`.                                                                                                                               | Public-repository MVP only; scope is not fine-grained      |
| Token storage          | GitHub access tokens are encrypted with AES-256-GCM and user-specific authenticated context.                                                                | Implemented                                                |
| Session storage        | Random opaque session token; only SHA-256 hash stored in PostgreSQL; seven-day expiry.                                                                      | Implemented                                                |
| Session cookie         | HTTP-only, SameSite=Lax; Secure enabled in production.                                                                                                      | Implemented                                                |
| CSRF origin validation | Cookie-authenticated unsafe requests under `/api` and logout require the configured Origin, or same-origin Referer fallback.                                | Implemented; defense in depth, not token-based             |
| Browser exposure       | API responses explicitly select allowlisted user and release fields; access tokens are not returned to the browser.                                         | Implemented                                                |
| Request validation     | Zod validates configuration, request inputs, and selected provider responses.                                                                               | Implemented                                                |
| HTTP headers           | Helmet is enabled; Express `x-powered-by` is disabled.                                                                                                      | Implemented                                                |
| Proxy trust            | `TRUST_PROXY_HOPS` is bounded and defaults to zero.                                                                                                         | Implemented; deployment must configure the exact hop count |
| Error handling         | Public errors avoid raw provider messages; unhandled request errors log an error class rather than a raw message.                                           | Implemented                                                |
| Data ownership         | Release queries include the authenticated owner; the composite database relation constrains releases to repositories owned by the same user.                | Implemented                                                |
| Publish authorization  | Publish uses a saved release intent, explicit confirmation, warning acknowledgments, fresh readiness checks, and current GitHub identity/permission checks. | Implemented                                                |
| Publish recovery       | Lifecycle transitions use compare-and-set behavior; conflicting tags/releases are not intentionally overwritten or retargeted.                              | Implemented                                                |
| CI permissions         | The checked-in CI workflow declares read-only repository contents permission.                                                                               | Implemented for this workflow                              |

These controls reduce risk but do not eliminate deployment, provider, account, or operational risk.

## 3. Findings and limitations

### S1 — High: encryption key rotation is not implemented

The application accepts one `TOKEN_ENCRYPTION_KEY`. The stored ciphertext format has a format version but the application does not implement a multi-key keyring, key identifiers, or an automated re-encryption job.

Replacing the key without re-encrypting stored tokens makes existing encrypted GitHub credentials unreadable.

**Required before production operations:** preserve the key in a dedicated secret manager, back it up under a separate access boundary, and implement and test a re-encryption migration or controlled reauthorization process before planned key rotation. Never replace the key alone.

### S2 — High: deployment is not multi-instance safe

The authentication rate limiter and GitHub repository read cache are in-memory. Session cleanup is scheduled inside the API process. There is no shared rate-limit store or distributed coordination.

**Required deployment constraint:** use one API instance. Before horizontal scaling, implement a shared rate-limit store and a deliberate cache/scheduler strategy, then test concurrent behavior.

### S3 — Medium: CSRF Origin validation is implemented; token-based CSRF is not

Cookie-authenticated state-changing requests under `/api` and `POST /auth/logout` are checked against the normalized origin of the configured `webBaseUrl`. A serialized `Origin` header takes precedence; when it is absent, a parseable `Referer` with the same origin is accepted. Missing, malformed, `null`, and untrusted origins are rejected with a 403 response. Safe methods are not subject to this check, and requests without a session cookie continue to the normal authentication behavior.

The GitHub OAuth callback remains a GET provider redirect and retains its independent single-use OAuth state-cookie validation. This is an Origin/Referer-based defense-in-depth control, not a synchronizer-token implementation; deployment should continue to use HTTPS, SameSite cookies, and same-origin routing.

**Operational requirement:** keep `webBaseUrl` set to the exact browser origin used by the deployed web application. Re-run the CSRF regression tests whenever authentication, routing, or cookie behavior changes.

### S4 — Medium: rate limiting is limited

The in-memory rate limiter applies to `/auth` routes and selected expensive authenticated operations: repository listing, commit analysis, readiness checks, and release publishing. The authenticated limiter uses the validated server-side user ID and defaults to 60 requests per 15 minutes across those operations. It returns the standard safe 429 response and rate-limit headers. Lightweight API endpoints are not charged against this bucket.

Both limiters use process-local storage. Counters reset when the API process restarts and are not coordinated across instances. The current deployment must remain single-instance; this is not a scaling-safe distributed abuse-control strategy.

**Required before multi-instance deployment or broad public exposure:** select and operate a shared rate-limit store, review endpoint-specific limits against real traffic, and test legitimate retry behavior against those limits.

### S5 — Medium: health checks do not establish database readiness

`GET /health` returns process status. It does not query PostgreSQL or GitHub. A healthy response is not proof that the application can authenticate users or publish releases.

**Required operational control:** monitor PostgreSQL independently and run deployment smoke tests that verify database access and authentication. A dedicated readiness check may be added in a future implementation.

### S6 — Medium: no built-in operational telemetry or backup automation

The repository does not configure metrics, tracing, alert delivery, a backup schedule, point-in-time recovery, or restore verification.

**Required operational control:** configure host/database monitoring, backup retention, access-controlled logs, alerting, and periodic restore drills before production use.

### S7 — Medium: no explicit graceful-shutdown/drain workflow

The current server startup does not implement a documented application-level shutdown sequence that drains active requests, stops the session purge scheduler, and disconnects Prisma. A process restart during an external publish operation may require recovery inspection.

**Required before reliable managed deployments:** implement and test graceful shutdown and deployment draining. Until then, avoid terminating an instance during a publish operation and inspect release history after unexpected restarts.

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

| Checklist item                                   | Result                                                                                   |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Least-privilege GitHub permission scope          | Partial: `public_repo` only; OAuth App scope is not fine-grained                         |
| OAuth callback and state validation              | Implemented; production callback configuration remains operator responsibility           |
| Session cookie and session storage               | Implemented; explicit CSRF Origin protection is enforced for cookie-authenticated writes |
| CSRF/origin policy                               | Implemented for cookie-authenticated API writes and logout; no synchronizer token        |
| CORS                                             | No CORS middleware is configured; keep deployment same-origin                            |
| Rate limiting                                    | Partial; auth per-IP and selected expensive API routes per-user; process-local           |
| Multi-instance behavior                          | Not supported                                                                            |
| Encryption key lifecycle and rotation            | Versioned key IDs, explicit legacy-v1 key, bounded idempotent rotation, conditional updates; operator execution and key retention remain required |
| Backup/key recovery                              | Operational procedure documented; no automated backup/key recovery system                |
| Owner-scoped data access                         | Implemented in release queries and reinforced by composite database relation             |
| Release idempotency and partial-failure recovery | Implemented and covered by service/API tests                                             |
| Secret-safe error handling                       | Implemented in configuration and HTTP error paths; operators must still protect logs     |
| Monitoring and incident response                 | Must be provided by the deployment operator                                              |
| Dependency audit and penetration test            | Not established by this review                                                           |

## 5. Pre-deployment gates

Do not represent the service as production-ready until the following are completed and verified:

- [x] Implement and test explicit Origin/CSRF protection for cookie-authenticated writes (PR #97 merged; CI passed).
- [x] Define and test per-user abuse limits for expensive authenticated API operations.
- [ ] Define a shared rate-limit store and scaling-safe strategy before multi-instance deployment.
- [x] Implement a safe encryption-key rotation procedure with versioned key IDs, bounded re-encryption, and compare-and-set updates (operator execution and verification remain deployment tasks).
- [ ] Implement graceful shutdown and deployment draining.
- [ ] Provision a production host and verify same-origin HTTPS routing.
- [ ] Provision PostgreSQL backups and complete a restore drill.
- [ ] Configure external monitoring and alert delivery.
- [ ] Run a dependency/security audit and address applicable findings.
- [ ] Perform a production-like smoke test using a dedicated GitHub test account and repository.
- [ ] Review this document after material authentication, authorization, persistence, or publish-flow changes.

## 6. Review conclusion

The implementation has a sound set of core safeguards for its current public-repository MVP, particularly around credential handling, owner-scoped release data, and explicit server-validated publishing.

The remaining findings are material. This review is a transparent record of current controls and gaps, not a security certification. Do not claim private-repository support, multi-instance safety, automated key rotation, built-in backup/monitoring, or production readiness until those capabilities are implemented and independently verified.
