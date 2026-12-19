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
- Verify deployment and collect feedback from at least three real users.
- Complete a retrospective and verify the M7 parent acceptance criteria.

**Current status (2026-12-19):** M7.1 through M7.4 are complete. ShipSafe v1.0.0 was published through ShipSafe. M7.5 is in progress and M7.6 remains blocked pending M7.5 closeout.

### M7.1–M7.4: release preparation and publication

**Outcome:** complete. Feature freeze/final verification, security and dependency audit, release notes, and publication of v1.0.0 through ShipSafe are recorded in issues #116–#118 and their linked PR/release evidence.

### M7.5: live demo and real-user feedback

**Outcome:** partially complete; issue #119 remains open.

Verified evidence:

- The Render-hosted demo is deployed over HTTPS; GitHub OAuth, repository selection, analysis, readiness, Release History, and review-screen checks have been exercised.
- The separate Neon `shipsafe-demo` project manual snapshot was restored to a separate branch. Read-only inspection found five expected tables, enum `ReleaseStatus`, four relations, and three successful Prisma migration records with zero unfinished migrations.
- Render platform failure-email delivery was confirmed using a deliberately failing temporary test service. The test service was suspended afterward.
- PR #144 merged the corresponding deployment and operations evidence documentation.

Limitations and remaining acceptance work:

- Three real, independent user feedback submissions have not been collected. Simulated personas do not satisfy this requirement.
- Application-level exception/HTTP-threshold alerts and Neon database alerts have not been verified.
- Scheduled/automated backup coverage and production-grade recovery objectives have not been verified. The manual snapshot restore drill does not establish these.
- A complete application rollback drill has not been verified.
- The live-demo smoke-test checklist is only partially verified; no production publish was performed during the documented smoke checks.
- Render free-tier hosting has availability/resource limitations and should continue to be described as a demo, not a production-reliability guarantee.

Do not mark M7.5 complete until its acceptance criteria are met or an explicit, documented scope disposition is approved. Do not invent user feedback or operational verification.

### M7.6: retrospective and milestone closeout

**Outcome:** blocked / not complete; issue #120 remains open. M7.6 depends on M7.5 completion, verification of the v1.0.0/live-demo evidence, feedback from at least three real users, and a documented retrospective with follow-up actions. Do not close the M7 parent milestone until these conditions are satisfied.

## Working rules

- Complete one milestone at a time. New ideas go to the backlog.
- Do not lower security or test quality to meet a date.
- Every milestone ends with a short retrospective.
- Assign every issue to exactly one correct milestone; verify the milestone issue counts after each merge.
