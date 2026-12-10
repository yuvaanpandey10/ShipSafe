# ShipSafe: Git and GitHub Workflow

How this project uses Git and GitHub. The same rules apply to every change, including the author's own, because working this way is part of the project's purpose.

## 1. Branching Model: GitHub Flow

- `main` is always releasable. Nobody commits to it directly.
- Every change is made on a short-lived branch and merged through a pull request (PR).
- Branches live days, not weeks.

**Branch names:** `<type>/<issue-number>-<short-description>`

| Type       | Use                                 | Example                           |
| ---------- | ----------------------------------- | --------------------------------- |
| `feat`     | New feature                         | `feat/12-ci-status-check`         |
| `fix`      | Bug fix                             | `fix/31-tag-conflict-message`     |
| `docs`     | Documentation                       | `docs/8-architecture-update`      |
| `test`     | Tests only                          | `test/20-version-rules`           |
| `chore`    | Tooling, dependencies               | `chore/3-eslint-setup`            |
| `refactor` | Code change without behavior change | `refactor/44-split-check-service` |

## 2. Commit Messages: Conventional Commits

Format: `type(scope): short description`

Examples:

- `feat(checks): add CI status readiness check`
- `fix(auth): redirect to sign-in when token expired`
- `docs: add architecture decision record for API-first`
- `feat(api)!: rename analysis endpoint` (the `!` marks a breaking change)

Rules:

- Imperative mood ("add", not "added").
- First line 72 characters or fewer.
- Explain _why_ in the body when it is not obvious.
- One logical change per commit.
- Commit message format is checked in CI (commitlint) once the project is set up.

This matters twice: it is good practice, and ShipSafe's own commit analysis and changelog depend on it.

## 3. Issues

Every piece of work starts as an issue.

- **Templates:** bug report, feature request, task.
- **Required content:** problem or goal, acceptance criteria (copied or adapted from `prd.md`), and links to related docs.
- **Labels:** `feature`, `bug`, `docs`, `test`, `chore`, `blocked`, `good first issue`, plus priority `P0` to `P2`.
- **Milestones:** one per roadmap milestone (M0 to M7).
- **Project board columns:** Backlog, Ready, In Progress, In Review, Done.

## 4. Pull Requests

- Link the issue with `Closes #N`.
- Keep PRs small (ideally under 400 changed lines).
- Fill in the PR template: what changed, why, how it was tested, screenshots for UI, checklist.
- Review your own PR first. Read the diff as if someone else wrote it.
- CI must pass. All conversations must be resolved.
- **Merge method: squash and merge**, with the squash commit message following Conventional Commits. This keeps `main` history clean and the changelog accurate.
- Delete the branch after merge.

**PR template checklist:**

- [ ] Linked issue
- [ ] Acceptance criteria met
- [ ] Tests added or updated
- [ ] Lint, type-check, tests pass locally
- [ ] Docs updated (README, OpenAPI, ADR if needed)
- [ ] No secrets or personal data in the diff

## 5. Branch Protection on `main`

Enable in repository settings:

- Require a pull request before merging.
- Require status checks to pass (lint, type-check, test, build).
- Require branches to be up to date before merging.
- Require conversation resolution.
- Disallow force pushes and deletion.
- Require linear history.
- A solo developer cannot formally require a second reviewer; compensate with the self-review step and, when available, invite a peer to review key PRs.

## 6. Continuous Integration (GitHub Actions)

| Workflow     | Trigger                                       | Steps                                                        |
| ------------ | --------------------------------------------- | ------------------------------------------------------------ |
| `ci.yml`     | Pull request, push to `main`                  | Install, lint, type-check, unit and integration tests, build |
| `e2e.yml`    | Pull request (can start as manual or nightly) | Playwright tests                                             |
| `codeql.yml` | Weekly and on PR                              | Security scanning                                            |
| `deploy.yml` | Release published                             | Deploy to production demo                                    |
| Dependabot   | Weekly                                        | Dependency update PRs                                        |

## 7. Versioning and Releases

- Semantic Versioning: `MAJOR.MINOR.PATCH`.
- Tags are `vX.Y.Z` and are created only from `main`.
- Each release has GitHub Release notes and an updated `CHANGELOG.md`.
- Pre-1.0 versions (`0.x.y`) are used during development milestones when useful.
- **v1.0.0 is released using ShipSafe itself.**

**Release checklist:**

1. All milestone issues closed; `main` is green.
2. Version proposed from commit history and reviewed.
3. Changelog reviewed and edited.
4. Readiness checks pass.
5. Tag and GitHub Release published.
6. Deployment verified.
7. Milestone closed; retrospective written.

## 8. Repository Files

| File                                                          | Purpose                                        |
| ------------------------------------------------------------- | ---------------------------------------------- |
| `README.md`                                                   | What it is, screenshots, quick start, links    |
| `LICENSE`                                                     | MIT                                            |
| `CONTRIBUTING.md`                                             | How to set up, branch, commit, and open PRs    |
| `CODE_OF_CONDUCT.md`                                          | Community standards                            |
| `SECURITY.md`                                                 | How to report vulnerabilities privately        |
| `CHANGELOG.md`                                                | Release history                                |
| `CODEOWNERS`                                                  | Review ownership                               |
| `.github/ISSUE_TEMPLATE/`, `.github/pull_request_template.md` | Templates                                      |
| `docs/adr/`                                                   | Architecture Decision Records                  |
| `.env.example`                                                | Required environment variables, no real values |

## 9. Security Hygiene

- Never commit secrets. If one leaks, rotate it immediately (removing it from history is not enough).
- Enable GitHub secret scanning and push protection.
- Use GitHub Actions secrets for tokens and keys.
- Pin or review third-party Actions.
- Enable Dependabot alerts and updates.

## 10. Daily Routine

1. Pick an issue from "Ready" and move it to "In Progress".
2. `git switch main && git pull`, then create a branch.
3. Make small commits with Conventional messages.
4. Push early and open a draft PR.
5. Self-review, run checks, mark ready.
6. Merge when CI is green; confirm the issue closed.
7. Write a short progress note at the end of the week.
