# ShipSafe: Git and GitHub Workflow

How this project uses Git and GitHub. The same rules apply to every change, including the author's own.

## 1. Branching model: GitHub Flow

- `main` is the protected integration branch and should remain releasable.
- Make every change on a short-lived branch and merge it through a pull request (PR).
- Branches should live days, not weeks.

**Branch names:** `<type>/<issue-number>-<short-description>`

| Type       | Use                                 | Example                           |
| ---------- | ----------------------------------- | --------------------------------- |
| `feat`     | New feature                         | `feat/12-ci-status-check`         |
| `fix`      | Bug fix                             | `fix/31-tag-conflict-message`     |
| `docs`     | Documentation                       | `docs/8-architecture-update`      |
| `test`     | Tests only                          | `test/20-version-rules`           |
| `chore`    | Tooling, dependencies               | `chore/3-eslint-setup`            |
| `refactor` | Code change without behavior change | `refactor/44-split-check-service` |

## 2. Commit messages: Conventional Commits

Format: `type(scope): short description`

Examples:

- `feat(checks): add CI status readiness check`
- `fix(auth): redirect to sign-in when token expired`
- `docs: add architecture decision record for API-first`
- `feat(api)!: rename analysis endpoint` (the `!` marks a breaking change)

Rules:

- Use imperative mood ("add", not "added").
- Keep the first line concise (72 characters or fewer is the project convention).
- Explain why in the body when it is not obvious.
- Make one logical change per commit.

The local Husky `commit-msg` hook runs Commitlint. The CI workflow separately checks the pull-request title against Conventional Commits. Do not describe commit-message validation as a CI job.

## 3. Issues and milestones

Every piece of work should start as an issue.

- **Templates currently present:** bug report, feature request, and task.
- **Required content:** problem or goal, acceptance criteria, and links to relevant docs.
- **Use existing repository labels:** `bug`, `enhancement`, `chore`, `ci`, `dependencies`, `security`, `safety`, `documentation`, `test`, `testing`, `quality`, `accessibility`, and the applicable `area:*` label.
- **Milestones:** M0 through M7, as listed in `docs/roadmap.md`. Assign each issue to exactly one milestone.
- **Board:** use the linked ShipSafe project board if configured; recommended columns are Backlog, Ready, In Progress, In Review, and Done.

Do not invent labels or assume an issue is tracked by a milestone until its GitHub issue shows that assignment.

## 4. Pull requests

- Link the issue with `Closes #N`.
- Keep PRs focused and reviewable; split unrelated work into separate issues/PRs.
- Fill in the repository PR template: summary, issue link, type, verification, documentation, and release-safety checklist.
- Review the full diff before requesting review.
- CI must pass and all review conversations must be resolved.
- The repository workflow recommends squash merging with a Conventional Commit title. The PR author must not merge their own change unless the repository owner explicitly directs it.
- Delete the feature branch after merge.

**PR checklist:**

- [ ] Linked issue and acceptance criteria addressed
- [ ] Tests added or updated for changed behavior
- [ ] Formatting, lint, typecheck, build, and tests pass
- [ ] OpenAPI and user-facing docs updated when behavior changes
- [ ] No secrets, tokens, or personal data in the diff
- [ ] No release can be published without explicit human confirmation

## 5. Branch protection

The following are recommended repository settings and must be verified in GitHub Settings; this document does not claim they are currently enabled:

- Require a pull request before merging.
- Require the PR title and Verify status checks to pass.
- Require branches to be up to date before merging.
- Require conversation resolution.
- Disallow force pushes and deletion of `main`.
- Require linear history if compatible with the chosen merge method.
- A solo developer cannot provide an independent second review; use a peer review for security-sensitive changes whenever possible.

## 6. Continuous integration and automation

| Workflow or automation     | Current status     | Purpose                                                                                 |
| -------------------------- | ------------------ | --------------------------------------------------------------------------------------- |
| `.github/workflows/ci.yml` | Implemented        | PR title check; format, lint, Prisma generation/validation, typecheck, build, and tests |
| `.github/dependabot.yml`   | Implemented        | Weekly npm and GitHub Actions dependency update PRs                                     |
| Playwright E2E workflow    | Planned (M6)       | Browser-level release journey tests; tracked in issue #85                               |
| CodeQL/security scanning   | Not yet configured | Static security analysis; include in M6 security review                                 |
| Deployment workflow        | Not yet configured | Production deployment after hosting and rollback strategy are selected                  |

## 7. Versioning and releases

- Use Semantic Versioning: `MAJOR.MINOR.PATCH`.
- Tags use `vX.Y.Z` and must target the repository's verified default branch head.
- ShipSafe creates GitHub Release notes from the reviewed changelog. A repository-level `CHANGELOG.md` is not currently generated automatically.
- Pre-1.0 versions (`0.x.y`) are used during development as defined by the PRD.
- **v1.0.0 is intended to be released using ShipSafe itself.**

**Release checklist:**

1. Relevant milestone issues are closed and `main` is green.
2. The version proposal is reviewed.
3. The changelog is reviewed and edited.
4. Fresh readiness checks pass and required warnings are acknowledged.
5. The maintainer explicitly confirms publication.
6. The Git tag and GitHub Release are verified.
7. Deployment is verified when deployment is available.
8. The milestone retrospective is recorded.

## 8. Repository documentation inventory

| File or directory                  | Current status          | Purpose                                                |
| ---------------------------------- | ----------------------- | ------------------------------------------------------ |
| `README.md`                        | Present                 | Product overview and documentation links               |
| `LICENSE`                          | Present                 | MIT license                                            |
| `docs/development-setup.md`        | Present                 | Local development setup                                |
| `apps/api/.env.example`            | Present                 | API environment variable template without real secrets |
| `.github/ISSUE_TEMPLATE/`          | Present                 | Bug, feature, and task templates                       |
| `.github/pull_request_template.md` | Present                 | Pull request checklist                                 |
| `CONTRIBUTING.md`                  | Planned (M6)            | Contributor setup and workflow                         |
| `CODE_OF_CONDUCT.md`               | Planned (M6)            | Community standards                                    |
| `SECURITY.md`                      | Planned (M6)            | Private vulnerability reporting                        |
| `CHANGELOG.md`                     | Not currently generated | Repository-level release history, if adopted           |
| `CODEOWNERS`                       | Not configured          | Review ownership                                       |
| `docs/adr/`                        | Not yet established     | Architecture Decision Records                          |

The missing public policies and operational documentation are tracked in issue #88.

## 9. Security hygiene

- Never commit secrets. If a secret leaks, revoke/rotate it; deleting it from the latest commit is not enough.
- Enable GitHub secret scanning and push protection where available; verify repository settings rather than assuming they are enabled.
- Use GitHub Actions secrets for automation credentials.
- Review third-party Actions and dependency updates before merging.
- Keep Dependabot alerts and updates enabled where repository settings permit.

## 10. Daily routine

1. Pick a ready issue and move it to In Progress.
2. Update from `main` and create the issue branch.
3. Make focused commits with Conventional Commit messages.
4. Push and open a draft PR early when useful.
5. Self-review the complete diff and run checks.
6. Request review; merge only after CI and required reviews pass.
7. Verify the issue and milestone state after merge.
8. Record meaningful progress and blockers.
