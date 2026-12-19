# ShipSafe: Development Roadmap

**Planning assumption:** one developer, approximately 10 hours per week. Milestone order and quality gates matter more than calendar estimates.

Every milestone ends with a working, tested, reviewed change merged to `main`. Work is tracked in GitHub milestones; milestone progress depends on issues being assigned to the correct milestone and closed.

## Milestone overview

| Milestone | Theme                       | Target outcome                                                        |
| --------- | --------------------------- | --------------------------------------------------------------------- |
| M0        | Project setup               | Repository, workspace, database foundation, and CI                    |
| M1        | Auth and repositories       | GitHub sign-in and repository selection                               |
| M2        | Readiness checks            | Safe, explainable checks and re-check                                 |
| M3        | Commits, version, changelog | Commit analysis, SemVer proposal, editable notes                      |
| M4        | Guided publish              | Review, explicit confirmation, safe publish, and recovery             |
| M5        | History and UI polish       | Complete responsive, accessible experience and consistent states      |
| M6        | Quality, docs, deployment   | E2E, coverage, security review, public docs, and deployment readiness |
| M7        | Release 1.0.0               | Self-hosted workflow used to publish v1.0.0                           |

## M0: Project setup

- Monorepo, strict TypeScript, lint, formatting, tests, and CI.
- PostgreSQL and Prisma foundation.
- Issue/PR templates, milestones, and Git workflow.

**Outcome:** the project foundation and CI are established.

## M1: Auth and repositories

- GitHub OAuth, server-side sessions, encrypted token storage, and logout.
- User/repository models and owner-scoped repository selection.
- Authenticated repository listing and API documentation.

**Outcome:** a user can sign in, select an eligible repository, and sign out.

## M2: Readiness checks

- GitHub API wrapper, bounded caching, and rate-limit handling.
- Common readiness result model and evaluators.
- CI status, default branch, exact latest commit, tag conflict, and changes-since-release checks.
- Authenticated readiness API and re-check behavior.

**Outcome:** readiness checks are test-covered and blocking failures are explicit.

## M3: Commits, version, changelog

- Conventional Commit parsing and commit history.
- SemVer proposal and validated overrides.
- Editable changelog generation.

**Outcome:** a repository analysis provides commit details, a proposed version, and release notes.

## M4: Guided publish

- Persistent release intent and lifecycle states.
- Review summary and explicit user confirmation.
- Fresh server-side readiness and branch/commit validation before GitHub writes.
- Idempotent tag and GitHub Release creation, conflict protection, and partial-failure recovery.
- Owner-scoped release history and detail views were delivered early alongside the backend foundation.

**Outcome:** complete. The saved review, explicit confirmation UI, fresh server-side validation, safe GitHub tag/release creation, partial-failure recovery, and owner-scoped release history are implemented. A real provider publishing smoke test against a dedicated test repository remains a deployment verification task, not a claim made by the automated test suite.

## M5: History and UI polish

- Consistent loading, error, empty, and retry states across all screens.
- Accessibility pass: keyboard use, focus visibility, labels, announcements, and status not conveyed by color alone.
- Responsive layout and clear release lifecycle explanations.
- Review the release history/detail experience on desktop and mobile.
- Resume saved release attempts after a reload without changing the saved intent ([issue #90](https://github.com/yuvaanpandey10/ShipSafe/issues/90)).

**Outcome:** complete. Release history can resume saved review attempts while preserving the reviewed intent and requiring fresh checks and explicit confirmation.

## M6: Quality, documentation, deployment

- Playwright end-to-end tests for sign-in (mocked provider), analysis, review, publish, and history ([issue #85](https://github.com/yuvaanpandey10/ShipSafe/issues/85)).
- React component/API-client tests and accessibility assertions ([issue #89](https://github.com/yuvaanpandey10/ShipSafe/issues/89)).
- At least 80% coverage on core domain logic, with coverage thresholds enforced in CI.
- Security review and dependency audit; address findings based on severity.
- Verify README, development setup, CONTRIBUTING, SECURITY, and CODE_OF_CONDUCT against the deployed system.
- Complete deployment guide and operations runbook, including backup/restore, key rotation, monitoring, and rollback.
- Complete and verify the OpenAPI reference.
- Document the supported single-instance deployment topology, production OAuth callback, HTTPS, trusted proxy configuration, migration deployment, secrets, and rollback ([issue #88](https://github.com/yuvaanpandey10/ShipSafe/issues/88)).
- Document operational health checks, safe logging, monitoring/alert requirements, backup/restore, key lifecycle limitations, incident response, and release rollback.
- Record the implementation security review and pre-deployment gaps.
- A public hosted deployment remains separate work: no hosting provider, production secrets, backup schedule, monitoring service, or live demo is configured by this repository.

**Outcome:** implementation and documentation acceptance criteria are complete on the current repository baseline: Playwright E2E, component/API tests, enforced 80% core-domain coverage, OpenAPI reference, deployment and operations guidance, security review, dependency audit, and regression evidence are recorded. The maintainer-reported 2026-12-17 workspace audit found no known vulnerabilities, the Dependabot page showed no open alerts, the effective dependency tree contained only `effect@3.22.1`, and the API suite passed 443/443 tests. The main CI run #248 passed. This does not mean ShipSafe is deployed or production-ready: hosting, production secrets, external monitoring, backups/restore drills, and production-like smoke tests remain operator/deployment gates and are explicitly not claimed as complete.

**Done when:** a new developer can follow the development setup, and an operator can follow the documented deployment and recovery procedures without relying on fabricated hosting guarantees. A public production launch still requires the pre-deployment gates in `docs/security-review.md`.

## M7: Release 1.0.0

- Feature freeze and final defect/security review.
- Complete changelog and release notes.
- Publish v1.0.0 using ShipSafe itself.
- Publish v1.0.0 using ShipSafe itself.
- Record the release scope decision and complete a retrospective.

**Current status (2026-12-19):** M7.1–M7.6 are complete under the revised v1.0.0 scope. ShipSafe v1.0.0 was published through ShipSafe. Live-demo deployment, operational production-readiness work, and external user-feedback collection are explicitly deferred and are not release or M7 closeout gates.

### M7.1–M7.4: release preparation and publication

**Outcome:** complete. Feature freeze/final verification, security and dependency audit, release notes, and publication of v1.0.0 through ShipSafe are recorded in issues #116–#118 and their linked PR/release evidence.

### M7.5: release verification and scope disposition

**Outcome:** complete by documented scope disposition; issue #119 is closed as not planned for v1.0.0 closeout.

- v1.0.0 publication through ShipSafe is verified.
- Existing hosted-demo, OAuth, repository analysis, readiness, history, review-screen, manual database snapshot-restore, and Render platform failure-email observations remain documented as limited evidence only.
- A complete hosted smoke-test, production-grade alerting, scheduled-backup assurance, application rollback drill, and three-user feedback campaign are not claimed as completed.
- Live-demo deployment and real-user feedback are removed from the v1.0.0/M7 acceptance criteria. They may be considered as separate future work if the maintainer chooses to pursue a public launch.
- The Render free-tier demo is not represented as production-grade hosting. No production publish or production-readiness guarantee is implied.

This is an explicit scope decision, not a claim that deferred activities occurred. The project accepts that v1.0.0 is released without a public-launch validation campaign.

### M7.6: retrospective and milestone closeout

**Outcome:** complete by documented retrospective and scope disposition.

The release delivered the planned ShipSafe v1.0.0 product and its release workflow. The release was published through ShipSafe. Documentation and CI/quality evidence were maintained through reviewed pull requests. The principal closeout decision is to keep public hosting, operational production hardening, and external user-feedback collection outside the v1.0.0 milestone rather than block the completed software release on optional post-release activities.

Follow-up work, only if a public launch is later approved, should be tracked separately: complete hosted smoke testing, establish suitable application/database alerting, verify backup and recovery objectives, rehearse application rollback, and collect feedback from real users. These are future-launch tasks, not outstanding v1.0.0 acceptance criteria.

M7 is closed on the revised scope. No user feedback, production deployment verification, backup automation, alerting, or rollback drill is represented as having happened unless separately evidenced.

## Working rules

- Complete one milestone at a time. New ideas go to the backlog.
- Do not lower security or test quality to meet a date.
- Every milestone ends with a short retrospective.
- Assign every issue to exactly one correct milestone; verify the milestone issue counts after each merge.
