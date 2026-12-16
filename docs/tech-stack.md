# ShipSafe: Technology Stack

**Status:** Accepted. The versions resolved by `pnpm-lock.yaml` are authoritative; dependency ranges in package manifests are not a substitute for the lockfile.

## Stack

| Area        | Technology                                         | Responsibility                                                                         |
| ----------- | -------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Language    | TypeScript, strict mode                            | Shared implementation language                                                         |
| Workspace   | pnpm monorepo                                      | `apps/api`, `apps/web`, and `packages/shared`                                          |
| Web         | React 19, Vite, Tailwind CSS 4                     | Dashboard, analysis, review, and history                                               |
| API         | Node.js 24, Express 5                              | Authenticated HTTP API and release orchestration                                       |
| Validation  | Zod 4                                              | Runtime validation of environment, requests, and provider responses                    |
| Database    | PostgreSQL                                         | Users, sessions, selected repositories, release lifecycle                              |
| Data access | Prisma 7                                           | Typed queries and versioned migrations                                                 |
| GitHub      | Octokit REST                                       | OAuth-adjacent API access, repository reads, CI checks, tags, and releases             |
| Security    | Node crypto AES-256-GCM, Helmet, HTTP-only cookies | Token encryption, security headers, session handling                                   |
| Tests       | Vitest and Playwright                              | API/domain/service tests, web component/API-client tests, and browser regression tests |
| CI          | GitHub Actions                                     | Formatting, lint, Prisma validation, typecheck, build, Vitest, and Playwright          |
| API docs    | OpenAPI 3.1 and Swagger UI                         | API contract and interactive reference                                                 |

## Important implementation decisions

- **GitHub API-first.** The hosted application does not clone untrusted repositories. Repository data and release operations use Octokit. Simple-Git is not part of the current runtime and local-repository support is deferred.
- **Server-side credentials.** GitHub access tokens are encrypted at rest with AES-256-GCM and a 32-byte environment key. Plain tokens are never returned to the browser.
- **Server-side sessions.** Session identifiers are random, stored as SHA-256 hashes, and delivered in HTTP-only cookies. Cookies use SameSite=Lax and Secure in production.
- **Owner-scoped persistence.** Release queries are scoped to the authenticated owner. The database relation also constrains a release to a repository owned by the same user.
- **Human-confirmed writes.** Draft creation persists review intent only. A separate authenticated publish request accepts explicit confirmation and warning acknowledgments; the server loads the saved intent and revalidates it before writes.
- **Idempotent recovery.** A unique owner/idempotency-key constraint prevents duplicate review records. Publish orchestration checks existing tags/releases and refuses conflicting content rather than overwriting it.

## Development commands

Run from the repository root:

```powershell
pnpm install --frozen-lockfile
pnpm -C apps/api db:generate
pnpm -C apps/api db:migrate
pnpm format:check
pnpm lint
pnpm typecheck
pnpm build
pnpm test
```

The root `pnpm test` command runs the workspace Vitest suites for the API and web app. Run browser regression coverage separately with `pnpm --filter @shipsafe/web test:e2e` after installing Chromium. The browser suite uses deterministic API fixtures and does not verify real OAuth or production publishing. No coverage threshold is configured.

## Deferred capabilities

- GitHub App installation and fine-grained permission model.
- Private-repository access (the current OAuth scope is `public_repo`).
- GitLab, Bitbucket, local repository mode, and monorepo support.
- Production hosting configuration and a deployed public demo; see the deployment guide and security review for current limitations.
