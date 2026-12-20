# ShipSafe operations runbook

**Status:** Operational procedures for the currently implemented application. The M7.5 demo runs on Render's free web-service plan with a separate Neon demo database. Render workspace email delivery and failure-only service notifications are configured, and a separate temporary Render service's deliberate failed-build test produced a failure email confirmed by the operator. This verifies Render platform failure-email delivery only, not application-level or Neon database alerts. A manual Neon snapshot restore was also verified on a separate branch, including schema and migration-history checks. Scheduled backups, application/database alerts, and production-grade operational controls remain unverified.

## 1. Operational boundaries

The documented initial topology is one Node.js API instance, PostgreSQL, GitHub REST API access, and a static web build behind a same-origin HTTPS reverse proxy.

The authentication limiter is per IP, and selected expensive authenticated API operations (repository listing, commit analysis, readiness checks, and release publishing) share a per-user limit of 60 requests per 15 minutes. Both limiters use process-local memory. Counters reset on process restart and are not shared between instances.

Do not scale the API horizontally without first replacing or coordinating the process-local authentication and authenticated API rate limiters and GitHub read cache. Session records are in PostgreSQL, but that does not make every other process-local facility distributed.

The application includes a process health check (`GET /health`) and a database readiness check (`GET /ready`). The readiness check executes `SELECT 1` through Prisma and returns `503` if PostgreSQL is unavailable.

The application does not currently include:

- Built-in metrics, tracing, or an alert manager.
- A durable background job queue.
- A distributed rate-limit store.
- An automated database backup system.
- A structured audit-event pipeline.
- A distributed deployment-drain protocol; the API process implements bounded single-instance graceful shutdown.
- Automated database backup and restore verification; operators must configure and test these externally.

Operators must provide infrastructure-level monitoring, backup, access control, and incident response.

## 2. Graceful shutdown and deployment drain

The API handles both `SIGTERM` and `SIGINT` through one idempotent shutdown path. The shutdown deadline is fixed at 30 seconds.

Sequence:

1. The process marks the application as draining. New requests (except `GET /health`) receive `503 server_draining` with `Retry-After: 5`; `/health` returns `503` with status `draining`.
2. The HTTP server stops accepting new connections and closes idle keep-alive connections.
3. The process waits for active HTTP responses, explicitly tracked release-publishing operations, and any session purge already in progress.
4. The session-purge scheduler is stopped.
5. Prisma disconnects after the drain completes.

A client disconnect does not cancel or untrack a release-publishing operation. The operation remains tracked until its promise settles.

If the 30-second deadline expires, the process logs a safe timeout classification, closes remaining HTTP connections, disconnects Prisma, and exits with a non-zero status. Work still in progress at the hard deadline may be interrupted; an interrupted publish must be treated as an uncertain outcome and reconciled using the release-operation recovery procedure below. The process never marks an unfinished publish as successful as part of shutdown.

Configure the hosting platform to send `SIGTERM` and allow at least 40 seconds before force-killing the process, so the 30-second application deadline plus platform scheduling overhead can elapse. Route new traffic away before termination where the host supports a pre-stop/drain hook. This is a single-process drain; it is not distributed coordination between multiple API instances.

Operator verification after deploying a version with lifecycle changes:

- Confirm the host sends `SIGTERM` on normal deployment termination.
- Start a long-running test request and a controlled publish in a dedicated test repository, then terminate the API process.
- Confirm new requests receive `503`, `/health` reports `draining`, and the process waits for in-flight work.
- Confirm logs show shutdown completion, or a timeout classification if the hard deadline was exceeded.
- After a timeout, inspect saved release state and GitHub tag/Release state before retrying; never assume a timed-out client request means the GitHub write failed or succeeded.

## 3. Health checks and first response

### Process health

Request:

```powershell
Invoke-WebRequest -Uri "https://YOUR_PUBLIC_HOST/health"
```

Expected response:

```json
{ "status": "ok" }
```

This confirms that the API process answered the request. It does not check database connectivity, GitHub availability, migrations, or the ability to publish.

### Database readiness

Request:

```powershell
Invoke-WebRequest -Uri "https://YOUR_PUBLIC_HOST/ready"
```

Expected response:

```json
{ "status": "ready" }
```

A `503` response with `not_ready` means PostgreSQL was unavailable or the readiness check was not configured. The readiness probe does not check GitHub OAuth or publishing availability.

### First-response checklist

When the application appears unavailable:

1. Check the hosting provider's process status and restart history.
2. Check the reverse proxy's upstream health and TLS certificate.
3. Request `/health` directly through the public HTTPS origin.
4. Inspect API logs for safe error classifications.
5. Check PostgreSQL service health and connection limits in the database provider console.
6. Check GitHub service status and API rate-limit information if provider requests are failing.
7. Check whether a deployment or migration happened immediately before the failure.
8. Avoid repeated manual publish attempts until the release's saved state and GitHub tag/release state have been inspected.

Do not expose database URLs, cookies, OAuth codes, GitHub tokens, or encryption keys while collecting diagnostics.

## 4. Logging and monitoring

### Current application logging behavior

The application uses process console logging. Configuration validation reports variable names and validation messages, not supplied values. Authentication failures log an error class rather than raw provider details. Unhandled request errors log the error class, not the error message. The session cleanup task logs deleted-session counts or a generic failure message.

These safeguards do not replace host-level log access controls and retention policies.

### Required infrastructure monitoring

Configure monitoring in the chosen hosting and database providers. At minimum, observe:

- API process uptime, restarts, CPU, memory, and event-loop/resource exhaustion.
- Reverse-proxy upstream errors, TLS certificate expiry, and request failures.
- HTTP 5xx rates and repeated 401/429/502 responses.
- PostgreSQL availability, storage, connection saturation, and backup success.
- GitHub API rate limiting and provider failures.
- Failed deployments and migration failures.
- Release attempts that remain in `PUBLISHING` or `TAG_CREATED` longer than expected.
- Backup age and restore-drill results.

For the current Render demo, the workspace notification destination is Email, the workspace default service preference is Only failure notifications, and the ShipSafe service setting is enabled (`notifyOnFail: notify`). On 2026-12-19, a separate temporary Render service (`shipsafe-alert-test`) was deliberately configured to fail its build; the operator confirmed receipt of Render's `build failed` email. The temporary service was suspended after the test. This verifies platform failure-email delivery, not application-level exception alerts, HTTP 5xx threshold alerts, or Neon database alerts. Configure and test those separately if the demo's risk or usage warrants it. ShipSafe does not ship configured application alert thresholds or promise response times.

### Safe log handling

Never log or attach:

- `Authorization` headers or GitHub access tokens.
- Session cookies or OAuth authorization codes.
- `GITHUB_CLIENT_SECRET` or `TOKEN_ENCRYPTION_KEY`.
- Full `DATABASE_URL` values.
- Unredacted provider response bodies.
- Private repository content or user data that is not required for diagnosis.

Restrict log access, use a defined retention period, and redact sensitive request metadata before exporting logs to third-party monitoring services.

## 5. Database backup

Use the database provider's supported automated backup or point-in-time recovery facility where available. This repository does not configure or verify provider backups.

In addition, operators may create a logical PostgreSQL backup using PostgreSQL client tools. Run this from a secure administrative environment with `DATABASE_URL` supplied through a protected environment variable:

```powershell
pg_dump --format=custom --no-owner --no-acl --file="shipsafe-backup.dump" "$env:DATABASE_URL"
```

The repository also provides [scripts/backup-postgres.ps1](../scripts/backup-postgres.ps1), which checks the exit code and confirms that the output file is non-empty:

```powershell
$env:DATABASE_URL = "postgresql://..."
pnpm exec pwsh -NoProfile -File scripts/backup-postgres.ps1 -OutputFile shipsafe-backup.dump
```

Check the exit code and confirm that the backup file exists and is non-empty. Store backups encrypted, restrict access, and keep them separate from application secrets.

The token-encryption key is required to decrypt the encrypted GitHub credentials contained in a database backup. Backing up the database without preserving the corresponding key securely can make those credentials unrecoverable.

Do not put the encryption key in the same storage location or access boundary as the database dump.

### Current M7.5 demo limitation

As of 2026-12-19, the operator created a manual Neon snapshot of `shipsafe-demo` `production` and used Neon's multi-step restore to create a separate `branch_from_snapshot_...` branch. Neon confirmed the existing `production` branch would remain unchanged. Read-only checks on the restored branch verified the expected five tables (`Release`, `Repository`, `Session`, `User`, `_prisma_migrations`), enum `ReleaseStatus`, four relations, and three Prisma migration records; an aggregate check returned 3 total, 3 successful, and 0 unfinished. This verifies a manual snapshot restore and schema/migration-history recovery into a separate branch. It does not verify every data record, application connectivity, automated/scheduled backups, or production-grade recovery objectives. Keep the restored test branch until evidence is recorded and cleanup is deliberately approved. The free-tier snapshot allowance and lack of a schedule remain limitations.

## 6. Restore procedure

Restore into a newly created, isolated PostgreSQL database first. Do not experiment against the live production database.

Inspect the backup archive:

```powershell
pg_restore --list "shipsafe-backup.dump"
```

Set `RESTORE_DATABASE_URL` to the connection string for the empty recovery database, then restore:

```powershell
pg_restore --no-owner --no-acl --dbname="$env:RESTORE_DATABASE_URL" "shipsafe-backup.dump"
```

After restore:

```powershell
pnpm -C apps/api db:status
pnpm -C apps/api db:validate
```

Run these commands with the intended recovery database environment. Verify that the expected tables and migrations exist, and perform an application-level verification in an isolated environment before considering a production recovery.

Record:

- Backup timestamp and source database.
- Restore target and operator.
- Migration status.
- Whether the complete encryption key set corresponding to the backup is available, including legacy key material if required.
- Application verification results.
- Any data loss relative to the recovery point.

A restore is not complete merely because `pg_restore` exits successfully. Perform periodic restore drills and record their results. The Neon manual snapshot drill above is a verified provider-console restore test; the generic `pg_dump`/`pg_restore` procedure remains an additional manual recovery path, not a scheduled backup.

## 7. Encryption key and OAuth credential lifecycle

New GitHub token ciphertexts use AES-256-GCM with a versioned key ID. The application decrypts v2 records using only the embedded key ID and decrypts legacy v1 records only with the explicitly configured `TOKEN_ENCRYPTION_KEY`. The authenticated context retains `user:<GitHub numeric ID>` and v2 additionally authenticates the ciphertext version and key ID.

Configuration:

- `TOKEN_ENCRYPTION_KEY`: legacy v1 key; retain until all v1 rows are migrated.
- `TOKEN_ENCRYPTION_KEYS`: JSON array of 1–8 unique key IDs and base64-encoded 32-byte keys.
- `TOKEN_ENCRYPTION_ACTIVE_KEY_ID`: key ID used for all new ciphertexts.
- `TOKEN_ROTATION_BATCH_SIZE`: optional page size from 1 to 100.

Follow [the token encryption key rotation procedure](token-encryption-key-rotation.md) for planned rotation. In brief: back up the database and keys, deploy the old and new keys together with the new key active, run `pnpm -C apps/api tokens:rotate-encryption-keys`, then run a second verification pass. A clean verification pass has zero failures, zero concurrent changes, zero newly rotated rows, and all scanned rows already using the active key. Keep old keys until the verification and rollback-retention requirements are satisfied. The command uses conditional updates, processes bounded pages, is safe to rerun, stops on decryption failure, and reports counts only.

**Never replace or remove an encryption key simply by changing an environment variable.** Losing a key can make the corresponding encrypted GitHub credentials unrecoverable. Database backups require the exact key set that encrypted their token records. Keep database backups and key backups in separate protected locations. Once every v1 record is migrated, the legacy `TOKEN_ENCRYPTION_KEY` may be omitted; remove old keyring entries only after a clean verification pass and the required rollback period.

For suspected key compromise:

1. Treat encrypted GitHub credentials as exposed.
2. Restrict or stop access to the affected application while assessing impact.
3. Revoke the affected OAuth App authorizations/tokens through GitHub's supported account/app controls.
4. Rotate the GitHub OAuth client secret if it may also be exposed.
5. Preserve the old key and affected database backup for controlled recovery and investigation.
6. Do not deploy a replacement encryption key until a verified migration or reauthorization procedure is ready.
7. Invalidate affected ShipSafe sessions as part of containment.
8. Verify that users reauthorize and that the application can access only the intended repositories.
9. Document the incident, affected data, and recovery actions.

## 8. Incident response

For a suspected credential leak, authorization bypass, cross-owner data exposure, or unintended GitHub write:

1. **Contain:** restrict public access or stop the affected API process if continued operation could cause harm.
2. **Preserve:** retain relevant deployment identifiers, safe logs, database backups, and GitHub-side evidence. Do not copy secrets into incident tickets.
3. **Assess:** determine which accounts, repositories, sessions, credentials, release records, tags, and GitHub Releases may be affected.
4. **Revoke:** revoke exposed OAuth authorizations and rotate exposed OAuth credentials using GitHub's supported controls.
5. **Recover:** restore service only after the root cause is understood and a fix is verified.
6. **Verify:** inspect affected release history and GitHub tag/release state. Confirm owner-scoped access and authentication behavior.
7. **Communicate:** notify affected users through an appropriate private channel and follow applicable disclosure obligations.
8. **Review:** document the timeline, root cause, data impact, remediation, and follow-up work.

Do not publish undisclosed vulnerability details in a public issue. Follow `SECURITY.md`.

## 9. Release-operation recovery

ShipSafe persists release intent and lifecycle status. Publishing performs fresh server-side validation and uses idempotent recovery. Conflicting tags/releases must not be overwritten or retargeted.

When a publish attempt appears stuck:

1. Open the owner's release history and inspect the saved release detail.
2. Record its status, target commit SHA, version, and tag.
3. Inspect the corresponding GitHub tag and Release in the repository.
4. Compare the tag's resolved commit with the saved target SHA.
5. Check whether a matching GitHub Release already exists.
6. Use the application's supported retry/resume flow when the saved intent is still valid.
7. If the default branch moved or the tag/release conflicts, stop and perform a new review rather than retargeting the saved release.

For an incorrect published release, do not silently delete the ShipSafe record or rewrite the tag. Preserve evidence and coordinate a corrective release. Any manual GitHub-side deletion or remediation must be explicitly authorized by the repository owner.

## 10. Application deployment rollback

Before an application rollback, determine whether database migrations have been applied. The repository does not include automatic down migrations.

- Roll back the application build only if it is compatible with the current database schema.
- Prefer a forward corrective migration when the schema has changed.
- Restore a database backup only after evaluating data loss and recovery-point implications.
- Verify authentication, database access, release history, and release-operation state after recovery.

Never use `prisma migrate reset` against production.

## 11. Routine operator checklist

### Before each deployment

- [ ] Confirm the exact commit and review included migrations.
- [ ] Confirm a recent backup and a known restore procedure.
- [ ] Confirm required secrets are present in the host secret manager.
- [ ] Confirm OAuth callback and public HTTPS origin.
- [ ] Run CI-equivalent checks for the commit.
- [ ] Confirm no unresolved publish operation needs attention.

### After each deployment

- [ ] Verify HTTPS and static asset loading.
- [ ] Verify `/health`.
- [ ] Verify database migration status.
- [ ] Verify sign-in and authenticated API access.
- [ ] Inspect logs for configuration, database, or provider errors.
- [ ] Verify release history and any in-progress release attempts.

### Periodically

- [ ] Review database backup success and retention.
- [ ] Perform and record an isolated restore drill.
- [ ] Review OAuth App access and repository permissions.
- [ ] Review dependency and security advisories.
- [ ] Review log access and retention.
- [ ] Reassess whether the single-instance deployment constraint is still acceptable.
