# Production deployment guide

**Status:** Deployment instructions for the currently implemented application. The repository includes a Render free-tier demo Blueprint, but it does not provide a hosted production environment, Docker image, or Kubernetes manifests. Following this guide does not by itself make a deployment production-ready.

## 1. Supported topology and limitations

The supported initial topology is one public HTTPS origin backed by a single Node.js API instance. The React build can be served by that API instance, as in the Render demo Blueprint, or by a reverse proxy that routes requests to the same API instance:

```text
Browser
  |
  | HTTPS, one public origin
  v
Reverse proxy / ingress
  |-- /, static assets       -> built React application (API or proxy)
  |-- /api/*                 -> ShipSafe API
  |-- /auth/*                -> ShipSafe API
  |-- /health                -> ShipSafe API
  |-- /ready                 -> ShipSafe API
  |-- /docs, /openapi.json   -> ShipSafe API
  |
  v
One Node.js API instance
  |-- PostgreSQL
  |-- GitHub REST API
```

Use one API instance. The authentication rate limiter and GitHub repository read cache are process-local. Session cleanup also runs inside the API process. There is no shared rate-limit store, distributed cache, job queue, or deployment coordination mechanism. Multiple API instances are therefore not a supported deployment topology.

Use one public HTTPS origin for the web application and API routes. The application does not configure cross-origin resource sharing (CORS). Do not put the web app and API on unrelated origins and then work around browser restrictions with permissive CORS headers.

The API exposes a process-level `/health` endpoint and a database readiness endpoint at `/ready`. `/health` confirms that the process can answer requests; `/ready` executes `SELECT 1` through Prisma and returns `503` if PostgreSQL is unavailable. Neither endpoint proves GitHub OAuth or publishing availability.

## 2. Prerequisites

- Node.js 24, as pinned in `.nvmrc`.
- pnpm 12.29.0, as pinned in the root `package.json`.
- PostgreSQL 16 or a compatible supported PostgreSQL service.
- A GitHub OAuth App.
- A public HTTPS origin and a reverse proxy capable of routing the paths listed above.
- A secure secret manager for the database connection string, OAuth credentials, and encryption key.
- A backup and restore facility for PostgreSQL.

Use a dedicated GitHub test account and repository for deployment verification. Do not use a valuable repository for first-time publish testing.

## 3. Configure the GitHub OAuth App

Create or configure a GitHub OAuth App in GitHub Settings → Developer settings → OAuth Apps.

Set:

- Homepage URL: `https://YOUR_PUBLIC_HOST`
- Authorization callback URL: `https://YOUR_PUBLIC_HOST/auth/github/callback`

Replace `YOUR_PUBLIC_HOST` with the actual HTTPS hostname. The callback must match the deployed `API_BASE_URL` origin and the callback path exactly.

The current OAuth scope is `public_repo`. This is not private-repository support and is not a GitHub App installation with fine-grained per-repository permissions. The OAuth client secret must remain server-side.

## 4. Configure production environment

Provide these variables to the API process through the host's secret/environment configuration. Do not put populated values in source control, build artifacts, frontend variables, or public documentation.

| Variable                         | Required value or purpose                                                             |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| `NODE_ENV`                       | `production`                                                                          |
| `PORT`                           | Port on which the API process listens                                                 |
| `DATABASE_URL`                   | PostgreSQL connection URI, using the database provider's documented TLS settings      |
| `GITHUB_CLIENT_ID`               | GitHub OAuth App client ID                                                            |
| `GITHUB_CLIENT_SECRET`           | GitHub OAuth App client secret                                                        |
| `TOKEN_ENCRYPTION_KEY`           | Legacy v1 key; base64 32-byte key. Required without keyring; omit after v1 migration. |
| `TOKEN_ENCRYPTION_KEYS`          | Optional JSON array of 1–8 unique key IDs and base64 32-byte keys.                    |
| `TOKEN_ENCRYPTION_ACTIVE_KEY_ID` | Active key ID; required with `TOKEN_ENCRYPTION_KEYS`.                                 |
| `API_BASE_URL`                   | Public HTTPS origin used to construct the OAuth callback URL                          |
| `WEB_BASE_URL`                   | Public HTTPS origin to which OAuth redirects return                                   |
| `TRUST_PROXY_HOPS`               | Exact number of trusted reverse-proxy hops between the API and the client             |

For a same-origin deployment, `API_BASE_URL` and `WEB_BASE_URL` should both be the same public origin, for example `https://shipsafe.example.com`. The application normalizes these values to their origins.

Generate a new encryption key in a secure environment:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Put the generated value directly into the host's secret manager. Do not commit it or paste it into issues or pull requests.

New token ciphertexts use a key-ID versioned format. Preserve the legacy key until all old records have been migrated. For planned rotation, configure the full keyring and follow [the token encryption key rotation procedure](token-encryption-key-rotation.md). Never replace or remove a key before a successful verification pass.

Set `TRUST_PROXY_HOPS` to the exact number of trusted proxies. For a direct connection to the API, use `0`. If a load balancer and ingress proxy both forward requests, configure the actual hop count. Do not set broad proxy trust merely to make client IP detection work: the authentication rate limiter uses the IP address Express derives.

`Secure` session cookies are enabled whenever `NODE_ENV=production`. Terminate HTTPS before browser traffic reaches the application. Do not expose the production application over plain HTTP.

The current application uses one `DATABASE_URL` for Prisma runtime access and migration commands. It does not currently provide separate runtime and migration database credentials. Account for that limitation in database-role design.

## 5. Build from a clean checkout

Run from the repository root:

```powershell
corepack enable
corepack prepare pnpm@12.29.0 --activate
node --version
pnpm --version

pnpm install --frozen-lockfile
pnpm -C apps/api db:generate
pnpm -C apps/api db:validate
pnpm format:check
pnpm lint
pnpm typecheck
pnpm build
pnpm test
pnpm --filter @shipsafe/web exec playwright install chromium
pnpm --filter @shipsafe/web test:e2e
```

The Node version should match `.nvmrc`; the pnpm version should match `packageManager` in the root manifest.

The Playwright suite uses deterministic browser/API fixtures. It does not verify a real production OAuth provider, production database, or actual GitHub publishing operation.

## 6. Database migration deployment

Before deploying a new application version:

1. Confirm that a recent database backup exists and that its restore procedure is known.
2. Review the migration files included in the exact application commit being deployed.
3. Confirm the database connection points to the intended production database.
4. Generate the Prisma client and deploy committed migrations:

```powershell
pnpm -C apps/api db:generate
pnpm -C apps/api db:validate
pnpm -C apps/api db:migrate:deploy
pnpm -C apps/api db:status
```

`db:migrate:deploy` applies pending committed migrations. It is not a development reset command. Never run `prisma migrate reset` or `db:migrate` against production.

The repository does not provide automated down migrations. Treat schema changes as forward-only. Prefer backward-compatible expand/contract migrations so an application rollback does not require reversing a database migration.

## 7. Start the API and serve the web build

The API production start command is:

```powershell
pnpm -C apps/api start
```

Build the web application with:

```powershell
pnpm -C apps/web build
```

Serve the generated `apps/web/dist` directory as static web assets through the reverse proxy or static hosting layer. Do not use the Vite development server as a production web server.

Configure the reverse proxy to serve the static web application for `/` and asset paths, and forward these paths to the API:

- `/api/`
- `/auth/`
- `/health`
- `/ready`
- `/docs`
- `/openapi.json`

Preserve the request method, path, query string, and required forwarding headers. Configure the API's `TRUST_PROXY_HOPS` to match the actual proxy chain. Keep the public browser-facing origin HTTPS.

The repository does not include a production reverse-proxy configuration. Validate the chosen proxy's routing and TLS configuration in the target environment before opening access to users.

## 8. Render free-tier demo deployment

The repository includes a Render Blueprint in `render.yaml` for a single Node web service. It builds the React application and API, then runs the API as the one public origin. The API serves `apps/web/dist` in production; local development remains on the existing Vite development server.

The Blueprint intentionally disables automatic deploys. Review the selected branch and commit in Render before starting a deployment. The Blueprint selects the Singapore region and the free plan; it does not provision a database or populate secrets.

After creating the service from the Blueprint, configure these environment variables in the Render service's private environment settings:

- `NODE_ENV=production`
- `DATABASE_URL`: the Neon pooled PostgreSQL connection string for the dedicated demo project.
- `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`: credentials for a GitHub OAuth App configured for the Render service's exact HTTPS origin.
- `TOKEN_ENCRYPTION_KEY`: a newly generated 32-byte base64 key, or the documented keyring variables.
- `API_BASE_URL` and `WEB_BASE_URL`: both set to the exact same Render HTTPS origin.
- `TRUST_PROXY_HOPS`: set only after confirming the actual trusted proxy chain for the deployed Render service. Do not guess this value.

Do not place populated values in `render.yaml`, source control, build logs, or public issue comments. Render supplies the listening `PORT`; do not hard-code it.

The GitHub OAuth App homepage must be the Render HTTPS origin and its callback must be `/auth/github/callback` on that same origin. Complete OAuth configuration before testing sign-in.

### Demo database migration

Use the dedicated Neon demo database only. Before applying migrations, verify the service's configured database target in the provider console without copying the connection string into chat or source control. Run the committed migration command from a trusted environment using the private connection string, then verify migration status:

```powershell
pnpm -C apps/api db:generate
pnpm -C apps/api db:validate
pnpm -C apps/api db:migrate:deploy
pnpm -C apps/api db:status
```

Do not run reset, seed, or development migration commands against the demo database. Do not run migrations automatically as part of every service start.

### Free-tier limitations and verification boundary

This is a public demonstration deployment, not a production reliability claim. Free compute may sleep when idle and cold-start on the next request. The service has one API process, process-local rate limiting/cache/session cleanup, and no horizontal scaling. The filesystem must be treated as ephemeral; do not store user data or release records there.

A successful Render `/ready` check proves that the process can respond and query PostgreSQL. It does not prove GitHub OAuth, publishing, backups, monitoring, alert delivery, restore capability, or rollback readiness.

**Current demo backup/restore evidence (2026-12-19):** In the `shipsafe-demo` Neon project, the operator created a manual snapshot of the `production` branch (`production at 2026-12-19 06:40:38 UTC (manual)`, no expiry) and completed Neon's multi-step restore into a separate `branch_from_snapshot_...` branch. Neon explicitly confirmed that the existing `production` branch would remain unchanged. Read-only checks on the restored branch verified the expected five tables (`Release`, `Repository`, `Session`, `User`, `_prisma_migrations`), enum `ReleaseStatus`, four relations, and three Prisma migration records; an aggregate migration check returned 3 total, 3 successful, and 0 unfinished. This verifies a manual snapshot restore and schema/migration-history recovery into a separate branch. It does not verify application connectivity against the restored branch, every data record, automated/scheduled backups, or production-grade recovery objectives. The free-tier snapshot allowance and lack of a schedule remain limitations; reassess backup coverage if usage or data criticality grows and budget permits it.

Render monitoring notification configuration was checked on 2026-12-19: the workspace notification destination is Email, the workspace default service preference is Only failure notifications, and the ShipSafe service reports `notifyOnFail: notify`. The operator confirmed access to the Render account email inbox. Render failure-email delivery was separately tested on 2026-12-19 using a temporary test service with an intentionally failing build; the operator confirmed receipt of Render's `build failed` email. The temporary test service was suspended after the test. This verifies Render platform failure-email delivery, not application-level exception/HTTP threshold alerts or Neon database alerts, which remain unconfigured/unverified. The test does not establish alert delivery for application or database events.

## 9. Graceful shutdown and host termination

The API handles `SIGTERM` and `SIGINT` with a bounded, idempotent shutdown sequence. The application drain deadline is 30 seconds. On signal, it stops admitting new application requests, reports `503` from `/health`, closes idle HTTP connections, waits for in-flight requests and release-publishing operations, stops and awaits the session-purge scheduler, then disconnects Prisma.

Configure the hosting platform to send `SIGTERM` and provide at least 40 seconds of termination grace before force-killing the process. Use a host pre-stop or traffic-drain hook to stop routing new traffic before termination where available. The implementation is process-local and does not coordinate drains across multiple instances; the supported deployment remains one API instance.

If the 30-second deadline expires, remaining HTTP connections are closed, Prisma cleanup is attempted, and the process exits non-zero. A publish request interrupted at the deadline has an uncertain external outcome. Inspect the saved ShipSafe release state and the GitHub tag/Release before retrying; do not infer success or failure from the disconnected client.

## 10. Post-deployment verification

Verify all of the following:

- The web application loads over HTTPS.
- Static assets load without mixed-content warnings.
- `GET /health` returns `200` and `{"status":"ok"}`.
- `GET /ready` returns `200` and `{"status":"ready"}`.
- `GET /docs` and `GET /openapi.json` are reachable if API documentation is intended to be public.
- The configured GitHub OAuth App callback matches the actual callback URL.
- Sign-in completes and the browser receives an HTTP-only, Secure, SameSite=Lax session cookie.
- An unauthenticated request to an authenticated API endpoint is rejected.
- The application can read the intended PostgreSQL database.
- A dedicated test account can list and select an authorized test repository.
- A controlled release review can be created and inspected.
- Any actual publish test uses a dedicated test repository and explicit human confirmation.
- No credentials, session cookies, access tokens, or database connection strings appear in browser responses or logs.

A successful `/health` response alone is not a complete deployment check.

## 11. Rollback

For an application-only rollback:

1. Stop routing new requests to the affected API instance.
2. Record the deployed commit and the failure symptoms.
3. Confirm whether the release workflow was in progress.
4. Deploy the previous known-good application build only if it is compatible with the current database schema.
5. Verify `/health`, authentication, database access, and release history.
6. Review any release attempt that was in progress before the rollback.

Do not assume a previous application build can run against a newer schema. Database rollback is not automated. Restore a database backup only after assessing data loss and recovery implications, and only into a controlled recovery environment.

Never retarget or overwrite an existing Git tag to roll back an application deployment. For an incorrect published release, preserve the original release record and coordinate a corrective release or an explicitly authorized GitHub-side remediation.
