# Project management

How ShipSafe work is tracked on GitHub.

## Milestones

One milestone per roadmap stage (see `roadmap.md`): M0 to M7. Every issue belongs to exactly one milestone.

## Labels

| Label          | Meaning                                              |
| -------------- | ---------------------------------------------------- |
| `bug`          | Something is broken                                  |
| `enhancement`  | New capability                                       |
| `chore`        | Setup, refactor, maintenance                         |
| `ci`           | CI and GitHub Actions                                |
| `dependencies` | Dependency updates (used by Dependabot)              |
| `security`     | Security-related change                              |
| `safety`       | Touches release-safety logic (CI gate, confirmation) |
| `area:api`     | `apps/api`                                           |
| `area:web`     | `apps/web`                                           |
| `area:shared`  | `packages/shared`                                    |
| `area:docs`    | `docs/` and README                                   |

## Board

A GitHub Project named "ShipSafe" with the columns Backlog, Ready, In progress, In review, Done. Issues and PRs are added automatically.

## Flow

Issue, branch `type/issue-number-description`, small Conventional Commits, PR with `Closes #N`, CI green, squash-merge.
