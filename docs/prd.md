# ShipSafe: Product Requirements Document (PRD)

**Version:** 1.0 (draft for v1.0.0 release)
**Status:** Accepted for development
**Related docs:** `project-vision.md`, `tech-stack.md`, `architecture.md`, `roadmap.md`, `git-workflow.md`

---

## 1. Summary

ShipSafe is an open-source web application that guides a developer through a safe GitHub release. It checks whether a repository is ready to release, proposes a version number and changelog from commit history, and publishes a GitHub Release only after explicit human confirmation. It keeps a record of every release.

**North-star check:** never release while CI is failing or still running.

## 2. Goals and Non-Goals

### Goals

1. Prevent common release mistakes with automated readiness checks.
2. Propose a correct semantic version and an editable changelog.
3. Keep a human in control of the final publish step.
4. Keep a history of releases and check results.
5. Be usable within minutes, with no config files required in the target repository.

### Non-Goals (v1.0.0)

- Not a CI/CD or deployment platform.
- Not a replacement for semantic-release, release-please, or changesets.
- No package publishing (npm, PyPI).
- GitHub only (no GitLab or Bitbucket).
- No monorepo support.
- Does not block or rewrite commits; it only reports.
- No team roles or organization management.

## 3. Users

- **Primary:** solo developer or small-team maintainer (1-5 contributors) who releases manually.
- **Secondary:** team lead or open-source maintainer who wants a consistent process and release history.

See `project-vision.md` for personas.

## 4. Glossary

| Term                | Meaning                                                                                      |
| ------------------- | -------------------------------------------------------------------------------------------- |
| Release             | A versioned snapshot of software, marked by a Git tag and published on GitHub                |
| Tag                 | A named pointer to a specific commit (for example `v1.2.0`)                                  |
| Semver              | Versioning as MAJOR.MINOR.PATCH                                                              |
| Conventional Commit | Commit message format like `feat: add login` or `fix: handle null`                           |
| Readiness check     | An automated test of whether the repository is safe to release                               |
| CI                  | Continuous integration: automated tests that run on each commit (for example GitHub Actions) |

## 5. MVP Scope (v1.0.0)

### Must-have features (essential)

| ID  | Feature              | Summary                                                                       |
| --- | -------------------- | ----------------------------------------------------------------------------- |
| F1  | GitHub sign-in       | Log in with GitHub OAuth                                                      |
| F2  | Repository selection | List repositories the user can release from and select one                    |
| F3  | Readiness checks     | Run checks and show clear pass / fail / warning results                       |
| F4  | Commit analysis      | Read commits since the last release and report Conventional Commit compliance |
| F5  | Version proposal     | Suggest next semver version with reasoning; user can override                 |
| F6  | Changelog draft      | Generate an editable changelog grouped by change type                         |
| F7  | Guided publish       | Review summary, confirm, then create tag and GitHub Release                   |
| F8  | Release history      | Persistent list of releases and their check results                           |

### Deferred (not in v1.0.0)

See section 10.

## 6. Functional Requirements

Each requirement has acceptance criteria that can be tested.

### F1: GitHub sign-in

**Story:** As a maintainer, I want to sign in with GitHub so that ShipSafe can access my repositories without a separate password.

Acceptance criteria:

- AC1: A "Sign in with GitHub" button starts the OAuth flow.
- AC2: After approval, the user lands on the repository list and sees their GitHub username.
- AC3: If the user denies access, they return to the home page with a clear message.
- AC4: Logging out ends the session and removes access to protected pages.
- AC5: Only the minimum required OAuth scopes are requested.

### F2: Repository selection

**Story:** As a maintainer, I want to pick a repository so that I can run a release for it.

Acceptance criteria:

- AC1: The list shows repositories where the user has permission to create releases.
- AC2: The list is searchable by name.
- AC3: Selecting a repository opens its release dashboard.
- AC4: A user with no eligible repositories sees an explanatory empty state.

### F3: Readiness checks

**Story:** As a maintainer, I want to know if my repository is safe to release so that I don't ship a mistake.

| Check                  | Rule                                                       | Severity                                      |
| ---------------------- | ---------------------------------------------------------- | --------------------------------------------- |
| CI status (north star) | Latest CI result on the release commit must be **passing** | **Blocking** if failing or running            |
| No CI configured       | No CI results found for the release commit                 | **Warning**, requires explicit acknowledgment |
| Release branch         | Release is created from the repository's default branch    | **Blocking** if different                     |
| Release commit         | Release targets the latest commit on the default branch    | **Blocking** if not the latest                |
| Tag conflict           | Proposed tag does not already exist                        | **Blocking** if exists                        |
| Changes exist          | At least one commit exists since the last release          | **Blocking** if none                          |

Acceptance criteria:

- AC1: Each check displays a status (pass, fail, warning) and a plain-language explanation.
- AC2: If CI is failing or still running, the Publish button is disabled and the reason is shown.
- AC3: If no CI is configured, the user must tick an acknowledgment before publishing.
- AC4: Checks can be re-run with a "Re-check" button.
- AC5: Check results are saved with the release record.

### F4: Commit analysis

**Story:** As a maintainer, I want to see what changed since the last release so that I know what I'm shipping.

Acceptance criteria:

- AC1: Commits since the latest release tag are listed (or all commits if there is no tag yet).
- AC2: Each commit is labeled as Conventional or Non-conventional, with its type (feat, fix, and so on) when valid.
- AC3: A summary shows how many commits follow the convention.
- AC4: Non-conforming commits produce a **warning only** and never block a release.
- AC5: Commits marked as breaking changes (`!` or `BREAKING CHANGE:`) are highlighted.

### F5: Version proposal

**Story:** As a maintainer, I want a suggested next version so that I don't skip or misnumber releases.

Rules:

- Any breaking change suggests a **major** bump.
- Otherwise any `feat` suggests a **minor** bump.
- Otherwise any `fix` (or other changes) suggests a **patch** bump.
- Before 1.0.0 (0.x.y), breaking changes bump **minor** (documented behavior).
- No previous tag: suggest `0.1.0` or `1.0.0`, user's choice.

Acceptance criteria:

- AC1: The proposed version and the reason are displayed.
- AC2: The user can override the version; invalid semver is rejected.
- AC3: A version that is lower than or equal to the latest release is rejected.
- AC4: The tag name uses the format `v<version>`.

### F6: Changelog draft

**Story:** As a maintainer, I want release notes written for me so that I can review instead of write.

Acceptance criteria:

- AC1: Commits are grouped by type (Features, Bug Fixes, Other) with breaking changes listed first.
- AC2: The draft is editable in the browser before publishing.
- AC3: Non-conventional commits appear under "Other changes".
- AC4: Edited text is preserved if the user re-runs checks.

### F7: Guided publish

**Story:** As a maintainer, I want one final review step so that nothing is published by accident.

Acceptance criteria:

- AC1: A summary screen shows repository, version, tag, commit, check results, and changelog.
- AC2: Publishing requires an explicit confirm action.
- AC3: On confirmation, ShipSafe creates the tag and the GitHub Release with the changelog as notes.
- AC4: Checks are re-validated immediately before publishing; if any blocking check now fails, publishing is cancelled with an explanation.
- AC5: Double-clicking or retrying does not create duplicate releases.
- AC6: On success, the user sees a link to the GitHub Release.

### F8: Release history

**Story:** As a maintainer, I want a record of past releases so that I can see what was released, when, and by whom.

Acceptance criteria:

- AC1: History lists version, date, publisher, and link to GitHub for each release made through ShipSafe.
- AC2: A release's saved check results and changelog can be viewed.
- AC3: History is visible only to the user who created the record.

## 7. Error and Edge-Case Behavior

| Situation                                           | Required behavior                                                                         |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| GitHub API unavailable                              | Show a clear error and a retry option. **Never publish** when checks cannot be completed. |
| OAuth token expired or revoked                      | Redirect to sign-in and return the user to where they were.                               |
| GitHub rate limit reached                           | Show when the limit resets; do not retry in a loop.                                       |
| Repository has no commits since last release        | Block with "Nothing to release".                                                          |
| Repository has no tags                              | Treat as first release and analyze full history.                                          |
| Very large commit history                           | Analyze a capped range with a visible notice (limit defined in architecture).             |
| Publish fails halfway (tag created, release failed) | Report the exact state and offer a safe retry; do not create duplicates.                  |
| Another release published meanwhile                 | Re-validation before publish detects it and cancels.                                      |

## 8. Non-Functional Requirements

| Area            | Requirement                                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Security        | Minimum OAuth scopes; tokens encrypted at rest and never logged; no secrets in repo; input validation on all endpoints; CSRF protection and secure session cookies |
| Safety          | No write action to GitHub without explicit user confirmation                                                                                                       |
| Reliability     | Publish is idempotent; failures leave a recorded, recoverable state                                                                                                |
| Performance     | Readiness checks complete in under 10 seconds for a typical repository; UI interactions respond in under 1 second                                                  |
| Usability       | First readiness check reachable within 5 minutes of reading the README; clear plain-language messages                                                              |
| Accessibility   | Keyboard-navigable, sufficient color contrast, status not shown by color alone                                                                                     |
| Maintainability | TypeScript strict mode; linting and formatting enforced in CI; layered code structure                                                                              |
| Testability     | At least 80% coverage on core logic (checks, version, changelog); Playwright covers the main flow                                                                  |
| Documentation   | README, setup guide, OpenAPI (Swagger) reference, architecture doc, contribution guide                                                                             |
| Observability   | Structured server logs without sensitive data; health-check endpoint                                                                                               |
| Compatibility   | Latest two versions of Chrome, Firefox, Safari, Edge                                                                                                               |

## 9. Assumptions and Risks

| Item                                                   | Notes                                                             | Mitigation                                  |
| ------------------------------------------------------ | ----------------------------------------------------------------- | ------------------------------------------- |
| Users have GitHub accounts and repository write access | Required by design                                                | Clear error when permission is missing      |
| CI status is readable via GitHub API                   | Works for GitHub Actions and most CI that reports checks/statuses | Treat unknown as "no CI" warning            |
| Scope creep                                            | Biggest risk for a solo project                                   | Fixed MVP; anything new goes to the backlog |
| GitHub rate limits                                     | Could affect checks                                               | Caching and conditional requests            |
| Tests depend on GitHub                                 | Slow and flaky                                                    | Mock GitHub in tests; few real smoke tests  |
| Single developer                                       | Limited time                                                      | Milestones with small, shippable increments |

## 10. Future Features (post v1.0.0)

Grouped by priority. None are part of v1.0.0.

**Next (v1.1 to v1.3)**

- Pre-release versions (alpha, beta, rc)
- Configurable readiness rules per repository
- Select a non-default release branch
- Slack or email notification after release
- Required-checks selection (only specific CI jobs count)
- Draft release creation (instead of publish)

**Later**

- Switch from OAuth App to GitHub App for finer permissions
- Webhooks for live CI status updates
- Team workspaces, roles, and approval before publish
- Release PR creation (release-please style)
- Local repository mode using Simple-Git
- Monorepo support
- Export release history (CSV/JSON)
- Public API and CLI

**Maybe**

- GitLab and Bitbucket support
- npm publishing
- AI-assisted changelog wording (always editable)

## 11. Success Metrics

| Metric                                | Target          |
| ------------------------------------- | --------------- |
| v1.0.0 released using ShipSafe itself | Yes             |
| Core logic test coverage              | 80% or higher   |
| Main flow covered by Playwright       | Yes             |
| CI green on every merge               | Yes             |
| Live demo                             | Deployed        |
| Quick-start                           | Under 5 minutes |
| External users tried it               | 3 or more       |

## 12. Definition of Done (for any feature)

1. Acceptance criteria met and verified.
2. Unit/integration tests written and passing.
3. Types, lint, and format checks pass in CI.
4. API changes reflected in OpenAPI docs.
5. User-facing change documented.
6. Reviewed and merged through a pull request.
