# ShipSafe: System Architecture

**Version:** 1.0 (initial design)
**Status:** Accepted for development

## 1. Architectural Principles

1. **API-first with GitHub as the source of truth.** ShipSafe reads repository data through the GitHub API instead of cloning repositories.
2. **Safety by design.** All write actions to GitHub happen in one place, behind explicit confirmation and re-validation.
3. **Layered and testable.** Business logic is pure TypeScript with no framework or network dependencies, so it is easy to unit test.
4. **Simple first.** A single deployable backend and a single frontend. No microservices.
5. **Decisions are recorded** as Architecture Decision Records (ADRs).

## 2. High-Level View

```text
┌──────────────────┐   HTTPS (JSON)   ┌────────────────────────────┐
│   React SPA      │ ───────────────► │  Express API (Node.js)     │
│   Tailwind CSS   │ ◄─────────────── │                            │
└──────────────────┘   session cookie │  routes → services → data  │
                                      └───────┬──────────┬─────────┘
                                              │          │
                                   Prisma     │          │  Octokit
                                              ▼          ▼
                                      ┌────────────┐  ┌──────────────┐
                                      │ PostgreSQL │  │  GitHub API  │
                                      └────────────┘  │  + OAuth     │
                                                      └──────────────┘
```

## 3. Key Decision: Where Does the Git Data Come From?

**ADR-001: Use Octokit for the MVP. Defer Simple-Git until local repository support.**

| Option                                      | Result                    |
| ------------------------------------------- | ------------------------- |
| A. API-first (Octokit)                      | **Chosen for v1.0.0**     |
| B. Ephemeral server-side clone (Simple-Git) | Deferred                  |
| C. Local/self-hosted mode (Simple-Git)      | Deferred (future feature) |

**Reasoning:**

- Every MVP check (CI status, default branch, latest commit, tags, commits since last tag, creating tag and release) is available through the GitHub API.
- Cloning repositories on a server adds cost, disk usage, slow requests, and security risks (untrusted repository contents).
- Simple-Git remains in the stack. It will be introduced behind a `GitProvider` interface in a post-1.0 milestone (local repository mode), so no rewrite is needed.

**Consequence:** the checks "uncommitted changes" and "unpushed commits" from the early vision do not apply to a hosted web app. They are replaced by "release targets the latest commit on the default branch", which protects against the same mistake.

## 4. Code Structure

Single repository (monorepo with workspaces):

```text
shipsafe/
├── apps/
│   ├── api/                  Express backend
│   │   └── src/
│   │       ├── routes/       HTTP endpoints, request validation
│   │       ├── services/     Use cases (ReleaseService, CheckService)
│   │       ├── domain/       Pure logic (checks, semver, changelog, commit parser)
│   │       ├── integrations/ GitHub client wrapper (Octokit)
│   │       ├── data/         Prisma access
│   │       ├── middleware/   auth, errors, rate limiting
│   │       └── config/
│   └── web/                  React frontend
│       └── src/
│           ├── pages/
│           ├── components/
│           ├── api/          typed API client
│           └── hooks/
├── packages/
│   └── shared/               Types and schemas shared by api and web
├── docs/                     ADRs, guides
└── .github/                  workflows, templates
```

**Layer rules (enforced in code review):**

- `routes` call `services` only.
- `services` use `domain`, `integrations`, and `data`.
- `domain` imports nothing from the other layers. This is where most unit tests live.
- Only `integrations/github` talks to Octokit; only `data` talks to Prisma.

## 5. Core Components

| Component                 | Responsibility                                                                   |
| ------------------------- | -------------------------------------------------------------------------------- |
| AuthService               | OAuth flow, session creation, token encryption                                   |
| RepositoryService         | List and fetch repositories the user can release from                            |
| CheckService              | Run readiness checks and return structured results                               |
| CommitAnalyzer (domain)   | Parse commit messages into type, scope, breaking flag                            |
| VersionService (domain)   | Compute proposed next version from commits                                       |
| ChangelogBuilder (domain) | Group commits into release notes                                                 |
| ReleaseService            | Orchestrate the publish flow, re-validate, create tag and release, record result |
| GitHubClient              | Thin wrapper around Octokit; the single place that writes to GitHub              |

## 6. Readiness Checks Design

Each check is a small function with the same shape: it takes repository context and returns a result with an ID, status (`pass`, `fail`, `warn`), severity (`blocking` or `warning`), and a human-readable message. New checks can be added without changing existing ones.

## 7. Data Model (initial)

| Entity      | Key fields                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------- |
| User        | id, githubId, username, avatarUrl, encryptedToken, createdAt                                      |
| Repository  | id, githubRepoId, fullName, defaultBranch, ownerUserId                                            |
| Session     | id (hash of the session token), userId, expiresAt, createdAt                                      |
| Release     | id, repositoryId, userId, version, tag, commitSha, changelog, status, githubReleaseUrl, createdAt |
| CheckResult | id, releaseId, checkId, status, severity, message, runAt                                          |

Release `status`: `draft`, `publishing`, `published`, `failed`.

Rules: unique constraint on (repositoryId, tag) to prevent duplicate releases; tokens encrypted with a key from the environment. Repository is unique per (ownerUserId, githubRepoId) and is saved when the user selects it. Session ids are stored hashed. Prisma lives in apps/api/prisma.

## 8. API Surface (v1, documented with OpenAPI/Swagger)

| Method | Path                             | Purpose                                                    |
| ------ | -------------------------------- | ---------------------------------------------------------- |
| GET    | `/auth/github`                   | Start OAuth                                                |
| GET    | `/auth/github/callback`          | Complete OAuth                                             |
| POST   | `/auth/logout`                   | End session                                                |
| GET    | `/api/me`                        | Current user                                               |
| GET    | `/api/repositories`              | Repositories user can release                              |
| POST   | `/api/repositories/:id/analysis` | Run checks, analyze commits, propose version and changelog |
| POST   | `/api/releases`                  | Publish a release (requires confirmation payload)          |
| GET    | `/api/releases`                  | Release history                                            |
| GET    | `/api/releases/:id`              | Release details                                            |
| GET    | `/health`                        | Health check                                               |

## 9. Main Flow: Publishing a Release

1. User opens a repository and starts an analysis.
2. API fetches default branch, latest commit, tags, commits since last tag, and CI status via Octokit.
3. Domain logic produces check results, version proposal, and changelog draft.
4. User reviews, edits changelog or version, and confirms.
5. `ReleaseService` **re-runs blocking checks**, creates a `publishing` record, then creates the tag and GitHub Release.
6. Record is marked `published` (with URL) or `failed` (with reason). A retry never duplicates.

## 10. Authentication and Security

- GitHub OAuth Authorization Code flow with a `state` parameter against CSRF.
- Server-side sessions in an HTTP-only, Secure, SameSite cookie.
- GitHub access token stored encrypted (AES-256-GCM, key from environment); never sent to the browser.
- Minimum scopes: `public_repo` for v1 (public repositories only). Private repository support is a later, deliberate decision (ADR-006).
- Input validation with Zod on every route.
- Rate limiting on auth and write endpoints; security headers via Helmet.
- Secrets only in environment variables; `.env.example` committed, `.env` never.
- Dependency scanning with Dependabot.

## 11. Error Handling and Logging

- A consistent error format: `{ error: { code, message } }`.
- Distinguish user errors (4xx), GitHub failures (502), and internal errors (500).
- Structured logs; tokens and personal data are never logged.

## 12. Testing Strategy

| Level       | Tool                   | Scope                                                                           |
| ----------- | ---------------------- | ------------------------------------------------------------------------------- |
| Unit        | Vitest                 | Domain logic: commit parser, version rules, changelog, each check (target 80%+) |
| Integration | Vitest + test database | Services and routes with a mocked GitHub client                                 |
| End-to-end  | Playwright             | Sign-in (mocked GitHub), analyze, review, publish, history                      |
| Smoke       | Playwright (few)       | Optional real run against a dedicated test repository                           |

## 13. Environments and Deployment (initial plan)

| Environment     | Purpose                                                                                             |
| --------------- | --------------------------------------------------------------------------------------------------- |
| Local           | Hosted PostgreSQL (Neon) through DATABASE_URL, no Docker required; run API and web with hot reload  |
| CI              | GitHub Actions: lint, type-check, test, build on every PR                                           |
| Production demo | Managed hosting for API, static hosting for web, managed PostgreSQL (provider chosen in roadmap M6) |

## 14. Architecture Decision Records

| ADR     | Decision                                                                                                                      | Status   |
| ------- | ----------------------------------------------------------------------------------------------------------------------------- | -------- |
| ADR-001 | API-first via Octokit; Simple-Git deferred                                                                                    | Accepted |
| ADR-002 | Monorepo with npm/pnpm workspaces                                                                                             | Accepted |
| ADR-003 | Layered backend with pure domain layer                                                                                        | Accepted |
| ADR-004 | Server-side sessions with encrypted token storage                                                                             | Accepted |
| ADR-005 | Human confirmation and re-validation required before any GitHub write                                                         | Accepted |
| ADR-006 | M1 auth and repository decisions: public_repo scope, Session table, per-user repository ownership, OpenAPI generated from Zod | Accepted |
