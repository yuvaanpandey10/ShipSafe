# Project management

How ShipSafe work is tracked on GitHub. The roadmap is the source of truth for milestone goals; GitHub issue assignments drive the visible milestone progress.

## Milestones

The repository has these milestones:

| Number | Milestone | Theme                       |
| ------ | --------- | --------------------------- |
| 1      | M0        | Project Setup               |
| 2      | M1        | Auth and Repositories       |
| 3      | M2        | Readiness Checks            |
| 4      | M3        | Commits, Version, Changelog |
| 5      | M4        | Guided Publish              |
| 6      | M5        | History and UI Polish       |
| 7      | M6        | Quality, Docs, Deployment   |
| 8      | M7        | Release 1.0.0               |

Assign every issue to exactly one milestone. A merged PR does not automatically make a milestone progress bar advance if its issue was not assigned to that milestone. After creating or closing milestone work, verify the issue's milestone and the milestone's open/closed counts.

## Repository labels

Use the existing labels below. Do not create near-duplicate labels without a clear reason.

| Label                                         | Meaning                                                  |
| --------------------------------------------- | -------------------------------------------------------- |
| `bug`                                         | Something is broken                                      |
| `enhancement`                                 | New capability                                           |
| `chore`                                       | Setup, refactor, maintenance                             |
| `ci`                                          | CI and GitHub Actions                                    |
| `dependencies`                                | Dependency updates                                       |
| `security`                                    | Security-related change                                  |
| `safety`                                      | Release-safety logic, CI gate, confirmation, or recovery |
| `documentation`                               | Documentation updates                                    |
| `test`                                        | Test-only work                                           |
| `testing`                                     | Test infrastructure and test coverage                    |
| `quality`                                     | Quality and reliability improvements                     |
| `accessibility`                               | Accessibility improvements                               |
| `area:api`                                    | `apps/api`                                               |
| `area:web`                                    | `apps/web`                                               |
| `area:shared`                                 | `packages/shared`                                        |
| `area:docs`                                   | Documentation and README                                 |
| `good first issue`                            | Suitable for a first contribution                        |
| `help wanted`                                 | Help from contributors is welcome                        |
| `duplicate`, `invalid`, `question`, `wontfix` | Issue triage labels                                      |

## Board

Use the repository's linked ShipSafe GitHub Project if it is configured. Recommended columns are Backlog, Ready, In Progress, In Review, and Done. Do not treat the board as authoritative for milestone progress; issue milestone assignments are authoritative.

## Issue workflow

1. Create an issue using the bug, feature, or task template.
2. State the problem, scope, acceptance criteria, and relevant documentation.
3. Assign the issue to one milestone and apply the existing type/area/priority labels that fit.
4. Create a branch named `type/issue-number-short-description`.
5. Implement one coherent change and use Conventional Commit messages.
6. Open a PR with `Closes #N`, verification details, and documentation updates.
7. Wait for required CI checks and review resolution.
8. Merge through the repository's approved merge method.
9. Verify that the issue closed and that the correct milestone counts changed.

## Quality rule

A closed issue means its stated acceptance criteria were met; it does not mean the entire product is production-ready. Keep E2E coverage, security review, deployment, operations, and documentation gaps open until each has evidence of completion.

## M7 closeout status (2026-12-19)

M7.1–M7.4 are complete, including publication of v1.0.0 through ShipSafe. The maintainer has explicitly revised the v1.0.0 scope: public/live-demo launch, three-user feedback collection, production-grade alerting, scheduled-backup assurance, and application rollback drills are deferred and are not M7 release gates. Existing hosted-demo and manual operational checks are recorded only as limited evidence; deferred work is not represented as completed. Issues #119 and #120 document the scope disposition and retrospective. Future public-launch work must be tracked separately and must not be implied by the v1.0.0 release status.
