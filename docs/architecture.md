# ShipSafe: System Architecture

**Status:** Current implementation reference. Update this document when an architectural decision changes.

## 1. Principles

1. GitHub is the source of truth for repository state, CI, tags, and published releases.
2. The server owns credentials, authorization, release intent, and every GitHub write.
3. A GitHub write requires explicit human confirmation and fresh server-side validation.
4. Data access is owner-scoped at the service and repository layers; database relations reinforce ownership.
5. Business logic is testable independently of Express, Prisma, and Octokit.
6. The hosted service does not clone or execute target-repository code.

## 2. Runtime topology

```text
Browser (React / Vite)
|  |
  v
Express API (Helmet, validation, auth middleware)
| --- |
|     |
|     |
  v                 v
PostgreSQL         GitHub REST API
```

The web development server proxies `/api` and `/auth` to the API. Production hosting must provide HTTPS and a same-origin routing strategy or a deliberately configured CORS/CSRF design; do not expose credential-bearing endpoints with permissive cross-origin settings.

## 3. Workspace boundaries

- `apps/web`: React UI, typed API client, accessible release workflow.
- `apps/api/src/routes`: HTTP routing, authentication middleware, Zod parsing, safe error mapping, OpenAPI.
- `apps/api/src/services`: use-case orchestration, authorization, provider interaction coordination.
- `apps/api/src/domain`: framework-independent readiness evaluators, release lifecycle, SemVer, Conventional Commit parser, changelog builder.
- `apps/api/src/integrations/github`: the only layer that calls Octokit/GitHub REST.
- `apps/api/src/data`: Prisma repositories and owner-scoped database access.
- `apps/api/prisma`: PostgreSQL schema and migrations.
- `packages/shared`: shared contracts where a stable cross-app type is appropriate.

Routes call services; services coordinate domain, integration, and data layers. Domain code does not import Express, Prisma, or Octokit.

## 4. Persistence model

- **User:** GitHub numeric identity, public profile fields, and encrypted access token.
- **Session:** SHA-256 hash of the opaque cookie token, owner ID, expiry, creation time.
- **Repository:** selected repository identity and default branch, scoped to its owner.
- **Release:** owner and repository relation, idempotency key, immutable reviewed intent (branch, full target SHA, version, tag, changelog, readiness snapshot), lifecycle timestamps, and safe failure stage/code.

The `Release` to `Repository` relation uses the owner ID as part of the relation so a release cannot reference another user's repository. Release list/detail queries always include the authenticated owner ID.

Release lifecycle states are `REVIEW`, `PUBLISHING`, `TAG_CREATED`, `PUBLISHED`, `BLOCKED`, `FAILED`, and `CANCELLED`. Transitions are controlled by the service and compare-and-set repository operations; there is no public endpoint that lets a browser set an arbitrary lifecycle state.

## 5. Authentication and trust boundaries

- GitHub OAuth Authorization Code flow validates a cryptographically random state value against a short-lived cookie.
- The current OAuth scope is `public_repo`; this is a deliberate public-repository MVP boundary. Do not claim private-repository support.
- Access tokens are encrypted with AES-256-GCM using a 32-byte environment key and authenticated user context.
- Session tokens are opaque, stored only as SHA-256 hashes, and sent in HTTP-only SameSite=Lax cookies; Secure is enabled in production.
- The browser receives explicit allowlisted user/release fields, never the access token or encrypted token.
- Request bodies and query parameters are validated with Zod. GitHub responses are validated before use.
- Helmet sets HTTP security headers. Express proxy trust defaults to zero and must be configured to the exact trusted proxy hop count in deployment.
- Logs and public errors avoid raw provider responses, tokens, and request secrets.

Production hardening still requires a deployment-specific review of TLS, origin policy, rate limiting across multiple instances, secrets rotation, database backups, monitoring, and abuse controls. SameSite cookies and JSON content types are useful defenses but must not be described as a substitute for a complete CSRF/origin review.

## 6. Readiness flow

The authenticated readiness API accepts repository ID, release branch, full commit SHA, and proposed tag. The service:

1. Confirms the repository is selected by the signed-in owner.
2. Refreshes repository identity and verifies push permission.
3. Reads the default-branch head, CI checks/statuses for the exact target commit, latest release tag, and proposed tag existence.
4. Evaluates CI, default branch, exact latest commit, tag conflict, and changes-since-release.
5. Returns structured check IDs, statuses, severities, explanations, and required warning acknowledgments.

`GET /api/readiness` performs a readiness read. `POST /api/readiness/recheck` invalidates the relevant repository cache before checking again. Unknown or unavailable GitHub state must not be converted into a passing result.

Commit analysis also returns the exact default-branch head SHA separately. Commit author timestamps can be backdated and are not a safe way to infer the current branch head.

## 7. Guided publish flow

1. The browser displays repository, branch, exact full SHA, proposed version/tag, changelog, and readiness results.
2. The user acknowledges each required warning and explicitly confirms publication.
3. `POST /api/releases` persists an owner-scoped review intent and idempotency key. This endpoint does not write to GitHub.
4. `POST /api/releases/{releaseId}/publish` accepts only `confirmed: true` and acknowledged warning IDs.
5. The server loads the saved intent for the authenticated owner, verifies selected-repository access, refreshes GitHub repository identity/permission, and re-runs readiness against the saved branch/SHA/tag.
6. The server creates and verifies an annotated tag, then creates or safely recovers the matching GitHub Release.
7. The release lifecycle is advanced with compare-and-set transitions. Conflicting tags/releases are never overwritten. Retries reuse the saved intent and inspect provider state to recover safely.
8. The UI reports success only after the API returns `PUBLISHED`; otherwise it shows a safe, actionable failure/retry state.

No browser-provided repository name, target SHA, tag SHA, release body, or lifecycle status is trusted by the publish operation.

## 8. API surface

The current OpenAPI document is served at `/docs`. Important authenticated endpoints include:

| Method | Path                                | Purpose                             |
| ------ | ----------------------------------- | ----------------------------------- |
| GET    | `/api/me`                           | Current signed-in user              |
| GET    | `/api/repositories`                 | List eligible repositories          |
| POST   | `/api/repositories/select`          | Select a repository by GitHub ID    |
| GET    | `/api/commits`                      | Analyze selected repository history |
| GET    | `/api/readiness`                    | Read readiness                      |
| POST   | `/api/readiness/recheck`            | Fresh readiness check               |
| POST   | `/api/version-proposal`             | Propose a version                   |
| POST   | `/api/version-proposal/validate`    | Validate an override                |
| POST   | `/api/changelog`                    | Generate changelog Markdown         |
| POST   | `/api/releases`                     | Save review draft; no GitHub writes |
| POST   | `/api/releases/{releaseId}/publish` | Explicitly confirm and publish      |
| GET    | `/api/releases`                     | Owner-scoped paginated history      |
| GET    | `/api/releases/{releaseId}`         | Owner-scoped release details        |
| GET    | `/health`                           | Process health                      |

## 9. Testing and operations

The repository contains 39 Vitest test files across API configuration, domain logic, GitHub/OAuth integrations, routes, security, services, the web API client, and React components. The root `pnpm test` script runs the workspace Vitest suites. One Playwright spec file contains four deterministic browser scenarios covering dashboard/history, repository-load failure, analysis/version proposal, and keyboard-accessible release detail. The Playwright suite mocks API requests and does not perform real GitHub writes.

CI runs formatting, lint, Prisma client generation/validation, typecheck, build, Vitest, an enforced API core-domain coverage run, and Playwright Chromium tests on pull requests and pushes to `main`. The API coverage run uses the V8 provider and requires at least 80% statements, branches, functions, and lines across `apps/api/src/domain` (excluding test files and the type-only `readiness-check.ts`).

Deployment and operations procedures are documented in `docs/deployment.md` and `docs/operations-runbook.md`. The implementation security review is in `docs/security-review.md`. These documents explicitly describe the current single-instance deployment constraint and outstanding pre-deployment gaps. No production host, backup schedule, monitoring service, or public demo is configured by this repository.

## 10. Deferred decisions

GitHub App installation, private repositories, multi-user teams, local repository mode, other Git providers, monorepos, webhooks, and package publishing are deferred beyond v1. Any change to credential scopes or write permissions requires a new security review and ADR.
