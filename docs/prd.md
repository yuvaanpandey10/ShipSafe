# ShipSafe: Product Requirements Document

**Version:** 1.1
**Status:** Accepted product requirements for v1.0.0; implementation status is tracked in the roadmap and GitHub issues.

## 1. Summary

ShipSafe is a GitHub-focused web application that checks release readiness, proposes a semantic version and changelog from commit history, and publishes a GitHub Release only after explicit human confirmation. It stores owner-scoped release history and supports safe recovery from partial publication failures.

**North-star safety rule:** never create or publish a release while required CI is failing or still running.

## 2. Goals and non-goals

### Goals

1. Prevent common release mistakes with explainable readiness checks.
2. Propose a semantic version and editable release notes.
3. Keep the maintainer in control of the final GitHub write.
4. Preserve a private-to-owner release audit history.
5. Require no configuration files in the target repository for the standard workflow.

### Non-goals for v1

- CI/CD platform or deployment automation.
- Package publishing to npm, PyPI, or other registries.
- GitLab or Bitbucket support.
- Local repository mode, monorepo support, or automated commit rewriting.
- Team roles and multi-person approval workflows.
- Replacing semantic-release, release-please, or changesets.

## 3. Users and glossary

Primary users are solo developers and small-team maintainers who release manually. A release is a versioned snapshot marked by a Git tag and GitHub Release. A readiness check evaluates whether the proposed branch, commit, CI state, tag, and change set are safe to publish.

## 4. MVP features

| ID  | Feature              | Requirement                                                      |
| --- | -------------------- | ---------------------------------------------------------------- |
| F1  | GitHub sign-in       | OAuth sign-in, server-side session, logout                       |
| F2  | Repository selection | List and select repositories where the user can push             |
| F3  | Readiness            | Explain pass/fail/warning results and allow a fresh re-check     |
| F4  | Commit analysis      | Analyze commits since the latest release tag                     |
| F5  | Version proposal     | Explain a SemVer proposal and validate overrides                 |
| F6  | Changelog            | Generate and allow editing release notes                         |
| F7  | Guided publish       | Review, acknowledge warnings, explicitly confirm, publish safely |
| F8  | Release history      | Owner-scoped history and release details                         |

## 5. Functional requirements

### F1 — GitHub sign-in

- OAuth state must be checked against a short-lived cookie.
- Session cookies are HTTP-only, SameSite=Lax, and Secure in production.
- The access token is encrypted at rest and never sent to the browser.
- Logout destroys the server-side session.

### F2 — Repository selection

- List repositories where the authenticated user has push-equivalent permission.
- Search by repository full name.
- Repository identity, name, and default branch are resolved from GitHub, not trusted from client input.
- Empty and provider-error states are explained.

### F3 — Readiness

The checks include:

| Check                 | Rule                                               | Severity                         |
| --------------------- | -------------------------------------------------- | -------------------------------- |
| CI status             | The exact release commit must have successful CI   | Blocking when failing or pending |
| No CI                 | No CI result exists for the exact commit           | Warning requiring acknowledgment |
| Release branch        | Must be the repository default branch              | Blocking                         |
| Release commit        | Must equal the current default-branch head         | Blocking                         |
| Tag conflict          | Proposed tag must not already exist                | Blocking                         |
| Changes since release | A change set must exist since the previous release | Blocking                         |

The API returns check IDs, status, severity, explanation, and acknowledgment requirements. Re-check bypasses the repository read cache. Unknown provider state must fail closed; provider errors must not be converted into a pass.

### F4 — Commit analysis

- List commits since the latest release tag, or a bounded history for the first release.
- Identify Conventional Commit compliance, type, scope, and breaking changes.
- Non-conventional commits are warnings and do not block publication.
- The exact default-branch head SHA is returned separately from author-dated commit history; author timestamps are not a safe source for identifying the current branch head.

### F5 — Version proposal

- Breaking changes propose a major bump; features propose minor; fixes/other changes propose patch.
- Before 1.0.0, breaking changes use the documented 0.x minor-bump behavior.
- First-release baseline is explicit.
- Overrides must be stable SemVer and greater than the latest release.
- The tag must be exactly `v<version>`.

### F6 — Changelog

- Group generated notes by change type and highlight breaking changes.
- Allow the user to edit the Markdown before publication.
- Preserve user edits when analysis is refreshed unless the user explicitly regenerates/discards them.
- Render untrusted commit text as text; do not interpret it as HTML.

### F7 — Guided publish

- Present repository, default branch, exact full commit SHA, version, tag, readiness results, required warnings, and the editable changelog for review.
- A user must explicitly authorize publication. Required warnings must be acknowledged individually.
- Creating a release review draft persists intent and a readiness snapshot only; it must not write to GitHub.
- The publish request accepts confirmation and warning IDs only. The server loads the saved owner-scoped intent; it does not trust client-supplied status, repository name, tag SHA, target SHA, or release body at publish time.
- Immediately before GitHub writes, the server refreshes repository permission/identity and revalidates readiness, branch head, tag target, and any existing release.
- Blocking failures, moved branches, tag conflicts, or conflicting releases stop publication without overwriting existing GitHub data.
- Duplicate requests and retries reuse the persisted idempotent release intent. Partial tag/release failures must be recoverable without duplicate tags/releases.
- On success, show the GitHub Release link and update release history.
- On provider uncertainty, show a safe retry state; never imply success until the server confirms PUBLISHED.

The end-user review/confirmation interface is tracked in [issue #86](https://github.com/yuvaanpandey10/ShipSafe).

### F8 — Release history

- Show release version, tag, repository, status, creation/publication time, and GitHub link when published.
- Show saved changelog, readiness snapshot, target commit, and lifecycle timestamps.
- Every list/detail query is scoped to the authenticated owner.
- Use bounded pagination and stable ordering.

## 6. Error and edge-case behavior

- GitHub unavailable or rate-limited: show a retryable, safe error; do not publish based on stale checks.
- Token revoked: require sign-in again.
- No changes since prior release: block.
- No CI results: require explicit warning acknowledgment.
- Large history: cap the range and disclose truncation.
- Publish fails after tag creation: persist a recoverable failure state and safely resume.
- Branch moves or a conflicting tag/release appears after review: stop; never retarget or overwrite.
- Concurrent retries: converge on the same saved release intent and provider objects.

## 7. Non-functional requirements

| Area            | Requirement                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| Security        | Least privilege, encrypted tokens, owner-scoped access, validated inputs, safe errors/logging, secure cookies |
| Safety          | No GitHub write without explicit human confirmation and server-side revalidation                              |
| Reliability     | Idempotent publishing, durable lifecycle, safe partial-failure recovery                                       |
| Performance     | Typical readiness check target under 10 seconds; avoid unbounded GitHub pagination                            |
| Usability       | Plain-language reasons, actionable errors, visible progress and retry states                                  |
| Accessibility   | Keyboard operation, visible focus, sufficient contrast, semantic labels, non-color status                     |
| Maintainability | Strict TypeScript, layered services, formatting/lint/type checks in CI                                        |
| Testability     | 80% core logic coverage and Playwright coverage of the primary journey                                        |
| Documentation   | Setup guide, README, OpenAPI, architecture, contribution and security policies                                |
| Observability   | Health check and logs that exclude credentials and sensitive provider payloads                                |

## 8. Deferred features

Pre-release versions, configurable checks, non-default release branches, notifications, GitHub App permissions, webhooks, teams/approvals, local Git mode, monorepos, export, CLI, other Git providers, and package publishing are post-v1 considerations.

## 9. Definition of done

1. Acceptance criteria are implemented and verified.
2. Unit/integration tests cover changed behavior; E2E covers the critical user journey.
3. Formatting, lint, typecheck, build, database validation, and tests pass in CI.
4. API behavior is represented in OpenAPI.
5. User-facing and operational documentation is updated.
6. Security-sensitive changes are reviewed for authorization, trust boundaries, replay, concurrency, and failure recovery.
7. The change is merged through a reviewed pull request; the issue and milestone tracking are correct.


## 10. User-facing trust and recovery clarity

The interface and onboarding copy must communicate the following without relying on color alone:

- **GitHub authorization:** explain before OAuth that the current `public_repo` scope grants read/write access to public repository resources, that ShipSafe can create tags and GitHub Releases after explicit confirmation, and that private repositories are not supported by this MVP. Do not describe the scope as read-only or fine-grained.
- **CI success:** distinguish successful CI from missing CI. Missing CI is a warning that requires explicit acknowledgment; failing or pending CI is blocking. Show which exact commit was checked.
- **Readiness severity:** label each result as Passed, Warning (acknowledgment required), or Blocked, with a plain-language reason and next step. Never communicate status by color alone.
- **Publication confirmation:** show repository, default branch, full target commit SHA, version/tag, changelog, readiness results, and the external GitHub write that will occur. The user must explicitly confirm.
- **Recovery:** explain whether a tag exists, whether a GitHub Release exists, and which operation remains incomplete. A retry must reuse the saved intent and must not imply success before provider state is confirmed.
- **History management:** use distinct labels for archiving/restoring a ShipSafe history record and permanently deleting a ShipSafe database record. State that these actions do not delete the corresponding GitHub Release or tag. Any GitHub-side deletion must be a separate, explicit operation and is outside the history-management workflow.
- **Demo boundary:** identify the hosted Render instance as a free-tier demonstration, not a production-reliability promise. Explain cold starts and the current backup/restore and monitoring limitations.

These are acceptance requirements for clarity and documentation; they do not authorize changing OAuth scopes, GitHub write behavior, or release lifecycle semantics in a documentation-only change.
