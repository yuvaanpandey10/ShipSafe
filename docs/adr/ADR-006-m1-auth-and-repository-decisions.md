# ADR-006: M1 authentication and repository decisions

**Status:** Accepted
**Milestone:** M1 (Auth and Repositories)

## Context

`architecture.md` left four M1 questions open: the OAuth scope, where sessions are stored, how repositories are stored per user, and how the OpenAPI spec is produced.

## Decisions

1. **OAuth scope: `public_repo`.** Classic OAuth Apps have no fine-grained permissions, and `repo` grants read/write access to private code. v1 supports public repositories only. Private repository support is a separate, deliberate decision (a later ADR, or a switch to a GitHub App). Organization-owned repositories may not appear until the organization approves the OAuth App.
2. **Server-side sessions in a `Session` table.** Columns: hashed session token (id), `userId`, `expiresAt`, `createdAt`. The raw token lives only in the HTTP-only cookie. This refines ADR-004.
3. **Repository ownership.** The repository list is fetched live from GitHub, so permissions are never stale. A `Repository` row is saved only when the user selects a repository. Uniqueness is `(ownerUserId, githubRepoId)`, because several users can release from the same repository.
4. **OpenAPI is generated from the Zod schemas** that validate each route, so the documentation cannot drift from the validation.

## Consequences

- The data model gains a `Session` entity (see `architecture.md` section 7).
- Classic OAuth App tokens do not expire but can be revoked. A 401 from GitHub is handled as "revoked, sign in again".
- Local development uses hosted Neon PostgreSQL, so the Docker Compose mentions are removed from the docs. Prisma lives in `apps/api/prisma`.
- A release must never proceed when CI is failing, running or unknown. M1 changes nothing about that rule.
