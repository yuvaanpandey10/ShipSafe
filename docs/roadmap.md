# ShipSafe: Development Roadmap

**Assumption:** one developer, about 10 hours per week. Total to v1.0.0: roughly **16 weeks**. Adjust durations to your real availability. Order matters more than dates.

**Approach:** build in thin, working slices. Every milestone ends with something that runs, is tested, and is merged to `main`.

## Milestone Overview

| Milestone | Theme                       | Duration | Result                                      |
| --------- | --------------------------- | -------- | ------------------------------------------- |
| M0        | Project setup               | 1 week   | Repo, tooling, CI running                   |
| M1        | Auth and repositories       | 2 weeks  | Sign in, list repositories                  |
| M2        | Readiness checks            | 3 weeks  | North-star CI check and other checks        |
| M3        | Commits, version, changelog | 3 weeks  | Analysis, version proposal, changelog draft |
| M4        | Guided publish              | 2 weeks  | Safe release creation                       |
| M5        | History and UI polish       | 2 weeks  | Release history, usable interface           |
| M6        | Quality, docs, deployment   | 2 weeks  | 80% core coverage, E2E, docs, live demo     |
| M7        | Release 1.0.0               | 1 week   | v1.0.0 released using ShipSafe itself       |

## M0: Project Setup (week 1)

- Create GitHub repository with README, LICENSE (MIT), `.gitignore`.
- Add project docs: vision, PRD, architecture, tech stack, roadmap, git workflow.
- Initialize monorepo (api, web, shared) with TypeScript strict mode.
- Add ESLint, Prettier, Vitest, and a basic first test.
- Add GitHub Actions CI (lint, type-check, test, build).
- Create issue and PR templates, labels, milestones, and a project board.
- Enable branch protection on `main`.
- Hosted PostgreSQL (Neon) and Prisma initialized (no Docker; see ADR-006).

**Done when:** a pull request with a trivial change runs CI green and is merged under protection rules.

## M1: Auth and Repositories (weeks 2-3)

- Register a GitHub OAuth App (development).
- Implement OAuth flow, sessions, encrypted token storage, logout. (F1)
- `User` and `Repository` models with migrations.
- Repository list with search and empty state. (F2)
- Basic frontend shell: sign-in page, repository list.
- Swagger set up with the first endpoints documented.

**Done when:** a user can sign in, see their repositories, and sign out. Auth tests pass.

## M2: Readiness Checks (weeks 4-6)

- GitHub client wrapper with caching and rate-limit handling.
- Check framework (common result shape).
- **CI status check first (north star)**, including running and no-CI cases.
- Default-branch, latest-commit, tag-conflict, and changes-exist checks. (F3)
- Dashboard showing check results with clear explanations and re-check.
- Unit tests for every check with mocked GitHub data.

**Done when:** every check is covered by tests and the dashboard disables publishing when a blocking check fails.

## M3: Commits, Version, Changelog (weeks 7-9)

- Conventional Commit parser with edge cases. (F4)
- Commit list and compliance summary in the UI.
- Version proposal rules, including 0.x behavior and override validation. (F5)
- Changelog builder and editable preview. (F6)
- High unit-test coverage on all three pieces of domain logic.

**Done when:** for a real repository, ShipSafe shows commits, a proposed version, and an editable changelog.

## M4: Guided Publish (weeks 10-11)

- Release model and statuses.
- Review summary screen with confirmation. (F7)
- Re-validation before publish and idempotent creation of tag and GitHub Release.
- Failure recovery for partial publish.
- Integration tests with a mocked GitHub client.

**Done when:** a release is created on a real test repository and a retry never produces duplicates.

## M5: History and UI Polish (weeks 12-13)

- Release history list and detail views. (F8)
- Loading, error, and empty states across the app.
- Accessibility pass (keyboard, contrast, status not by color alone).
- Responsive layout.

**Done when:** the full flow is usable end to end without console errors.

## M6: Quality, Docs, Deployment (weeks 14-15)

- Playwright end-to-end tests for the main flow.
- Reach 80% coverage on core logic; fix gaps.
- Security review against the architecture checklist; dependency audit.
- README with screenshots and 5-minute quick start, CONTRIBUTING, SECURITY, CODE_OF_CONDUCT.
- Complete OpenAPI reference.
- Deploy API, web, and database; configure production OAuth App; add deployment workflow.

**Done when:** a stranger can follow the README and run or use the live demo.

## M7: Release 1.0.0 (week 16)

- Final bug fixing only; feature freeze.
- Write the first CHANGELOG.
- **Release v1.0.0 using ShipSafe itself** and record it.
- Announce and request feedback from at least 3 real users.

**Done when:** v1.0.0 is published on GitHub with release notes and a live demo.

## After 1.0.0

Prioritize from the future features list in `prd.md` based on user feedback. First candidates: pre-release versions, configurable rules, and notifications.

## Working Rules

- One milestone at a time. New ideas go to the backlog, not into the current milestone.
- If a milestone slips by more than 50%, cut scope, not quality.
- Each milestone ends with a short written retrospective (what worked, what to change).
- Keep a visible weekly note of progress in the project board.
