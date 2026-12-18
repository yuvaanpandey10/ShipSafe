# ShipSafe v1.0.0 — Release notes (review draft)

**Status:** Review draft; not a published release.  
**Candidate snapshot:** `4f14cc631688cf1422c636fccebb73888aea131c` (2026-12-18; current `main` after M7.1 and M7.2 evidence merges and post-freeze defect fixes).  
**Reviewed commit range:** `fcb7648370dfbaf6482af8da3cb4639b48be9d1e..4f14cc631688cf1422c636fccebb73888aea131c` (initial repository commit through the current release-candidate snapshot).  
**Release tag:** Proposed `v1.0.0`; no production tag or GitHub Release has been created.

This is the first planned ShipSafe release. The notes describe functionality present in the candidate snapshot; they do not claim that a hosted production service exists.

## Highlights

ShipSafe provides a guided, safety-first workflow for preparing GitHub releases. It checks repository readiness, analyzes commit history, proposes a semantic version, lets maintainers edit release notes, and requires explicit human confirmation before creating a Git tag and GitHub Release.

## Features

- **GitHub sign-in and repository selection:** OAuth-based sign-in, server-side sessions, and owner-scoped access to eligible repositories.
- **Release readiness:** checks repository branch and commit state, CI status, tag conflicts, the latest release commit, and changes since the previous release. Readiness can be rechecked before publication.
- **Commit analysis and version proposals:** parses Conventional Commits and proposes semantic versions.
- **Editable release notes:** generates a changelog draft for maintainer review and editing.
- **Guided publishing:** persists the reviewed release intent, requires explicit confirmation and warning acknowledgments, and revalidates readiness and the target commit immediately before GitHub writes.
- **Release history and recovery:** owner-scoped release history, saved review drafts, resume after reload, and lifecycle-aware recovery for interrupted publishing.
- **Draft management:** save review drafts without publishing; resume a saved review in the dashboard; delete one review draft or all of the current user's review drafts. Deletion is limited to drafts in the review state.
- **GitHub readiness resilience:** bounded retries for transient GitHub network/5xx failures and clearer handling of revoked credentials, rate limits, and permission failures.
- **Explicit repository selection after publishing:** successful publication clears the dashboard's active repository selection so maintainers deliberately choose a repository for the next workflow.
- **Readiness handling for CI:** intentionally skipped CI checks are distinguished from failed or pending checks and do not incorrectly block release readiness.
- **Workspace restoration:** selected repository, commit analysis, and the complete release-review workspace (including version proposal, changelog, readiness, and publish options) are restored across page refreshes.
- **GitHub history resilience and diagnostics:** transient commit-history failures are handled without silently accepting invalid history; authenticated history failures receive safer, more useful diagnostics.

## Security and reliability

- GitHub access tokens remain server-side and are encrypted at rest using AES-256-GCM with versioned key identifiers and an operator-run rotation procedure.
- Opaque session tokens are stored as hashes; OAuth state is validated.
- Cookie-authenticated writes validate request origin.
- Repository and release data access is owner-scoped.
- Selected expensive authenticated operations have per-user rate limits.
- Publishing uses a saved intent, fresh server-side validation, compare-and-set lifecycle transitions, and idempotent recovery behavior.
- The API implements bounded single-process graceful shutdown and request/publish draining.
- CI includes formatting, linting, type checking, builds, automated tests, Playwright browser regression tests, dependency auditing, and enforced core-domain coverage.

## Compatibility and deployment requirements

- Node.js 24 and pnpm 12.29.0 are the documented toolchain.
- PostgreSQL 16 or a compatible PostgreSQL service is required.
- Deploy the committed Prisma migrations to the intended database before running the application.
- Configure a GitHub OAuth App with the exact HTTPS callback URL. The current OAuth scope is `public_repo`; private-repository access is not supported by this OAuth configuration.
- The documented initial topology is one API instance behind a same-origin HTTPS reverse proxy, with PostgreSQL. Configure the exact trusted-proxy hop count.
- Provide database, OAuth, and token-encryption secrets through a secure host secret manager. Never put populated secrets in source control or frontend configuration.
- Keep encryption keys backed up separately from database backups. Follow the documented key-rotation and verification procedure; losing the key material can make stored GitHub credentials unrecoverable.
- See [deployment guide](deployment.md), [operations runbook](operations-runbook.md), [security review](security-review.md), and [token encryption key rotation](token-encryption-key-rotation.md).

## Known limitations and operational gaps

- **No hosted production environment is included or configured by this repository.** Hosting provider, public domain, production OAuth callback, production secrets, and live demo remain deployment work.
- Multi-instance API deployment is not supported. Rate limiters, GitHub read cache, session cleanup, and shutdown coordination are process-local.
- The repository does not configure built-in metrics/tracing, alert delivery, automated database backups, point-in-time recovery, or restore drills. These must be provided and verified by operators before production use.
- `GET /health` reports process health only; it does not prove database or GitHub readiness.
- The Playwright E2E suite uses deterministic fixtures. It does not prove real production OAuth, production database, or live GitHub publishing behavior.
- The implementation security review is a code/configuration review, not an independent penetration test, external audit, or production certification.
- The documented deployment baseline uses one database URL for Prisma runtime and migration commands; separate runtime and migration credentials are not currently provided by the application.
- GitHub OAuth currently requests `public_repo`; private repositories and fine-grained GitHub App installation permissions are outside this release's scope.

## Verification evidence

- Current release-candidate snapshot: `4f14cc631688cf1422c636fccebb73888aea131c` (`main`, after PRs #127–#135).
- Full post-merge CI passed on the current release-candidate snapshot: [CI run #324](https://github.com/yuvaanpandey10/ShipSafe/actions/runs/50297808038), including dependency audit, formatting, lint, typecheck, build, Prisma validation, tests, core-domain coverage, and Playwright browser E2E.
- The post-freeze defect fixes in PRs #129–#133 address skipped-CI readiness handling, repository and analysis persistence, safe diagnostics for commit-history failures, and full release-workspace restoration. Their changes are included in the reviewed range.
- M7.1 sandbox publish, release-history/reload checks, and idempotent retry/recovery tests are recorded in [M7.1](https://github.com/yuvaanpandey10/ShipSafe/issues/116).
- M6 security, dependency, test, coverage, OpenAPI, deployment, and operations evidence is recorded in [security review](security-review.md), [roadmap](roadmap.md), and the linked CI workflows.
- The dedicated sandbox repository has separate `v0.1.0` and `v0.1.1` releases. Neither is a ShipSafe production `v1.0.0` release.

## Before publication

1. Reconfirm the final `main` commit and update the candidate snapshot and commit range above if it changes.
2. Confirm M7.1, M7.2, and M7.3 evidence is recorded and all required checks pass.
3. Complete the deployment/operations gates before describing ShipSafe as hosted or production-ready.
4. Publish only through ShipSafe's guided flow after all prerequisites and readiness checks pass and the maintainer explicitly confirms.

---

This document is a review draft for M7.3. It does not create a tag, GitHub Release, deployment, or publish operation.
