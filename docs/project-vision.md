# ShipSafe: Project Vision

> **Status:** Draft v0.2. Scope and north-star decisions are accepted. Items marked `TODO (author)` (personal experience, competitor research) are pending and must be completed before the first public release.

## Accepted Product Decisions

| #   | Decision                                                                                                                            | Rationale                                                                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| D1  | **Scope:** ShipSafe validates commits and proposes a version and changelog. It never publishes without explicit human confirmation. | Keeps the project buildable by one person and gives it a safety-first identity.                                          |
| D2  | **North star failure:** releasing while CI is failing or still running.                                                             | Most damaging failure, reliably checkable via the GitHub API, easy to test and demo. The MVP is built around this check. |

## 1. Project Overview

**ShipSafe** is an open-source web application that helps developers release software from GitHub repositories safely and consistently.

It connects to a developer's GitHub account, analyzes a repository's commit history and current state, and guides the developer through a release:

1. **Check** whether the repository is ready to release.
2. **Review** a proposed version number and changelog generated from commit history.
3. **Confirm** and publish a tagged GitHub Release.
4. **Record** what was released, when, and by whom.

ShipSafe is built for people who release manually today and find heavyweight automation tools too complex or too risky to adopt.

> **Beginner note:** A _release_ is a named, versioned snapshot of software (for example `v1.4.2`), usually marked with a Git _tag_ and published on GitHub with notes describing what changed. _Semantic versioning_ (semver) numbers versions `MAJOR.MINOR.PATCH`, where the number that increases signals how significant the change is.

## 2. Problem Statement

Releasing software with Git and GitHub is a sequence of small manual steps. Each step is easy to get wrong, and mistakes are hard to undo once a release is public.

Typical failures:

- **Wrong state:** tagging from the wrong branch, or with uncommitted or unpushed changes.
- **Unverified quality:** releasing while CI is failing or still running.
- **Wrong version:** skipping or duplicating a version, or releasing a breaking change as a patch.
- **Poor communication:** missing, empty, or inconsistent changelog and release notes.
- **Inconsistent commit history:** unstructured commit messages make it hard to tell what changed or how big the change is.

Existing tools automate versioning and changelogs, but they typically require strict conventions and CI configuration up front. They offer little help with the question developers actually ask before releasing: **"Is it safe to release right now?"**

## 3. Why This Problem Matters

- **Releases are hard to undo.** Deleting a published tag or release breaks anyone who has already pulled it.
- **Mistakes are cheap to prevent and expensive to fix.** A check before release costs seconds; a bad release costs trust and time.
- **Small teams have no release engineer.** Solo developers and small teams carry the full risk without dedicated process or tooling.
- **Release history is often undocumented.** Without a record, it is unclear who released what, when, and why.

## 4. Target Users

|                 | Primary                                                    | Secondary                                                |
| --------------- | ---------------------------------------------------------- | -------------------------------------------------------- |
| **Who**         | Solo developer or small-team maintainer (1-5 contributors) | Team lead or open-source maintainer                      |
| **Skill level** | Junior to mid-level                                        | Mid to senior                                            |
| **Today**       | Releases manually with `git tag` and the GitHub UI         | Reviews releases by hand or relies on tribal knowledge   |
| **Pain**        | Fear of mistakes; existing tools feel too heavy            | No consistent process or audit trail across contributors |

## 5. User Personas

> Illustrative personas. Validate them with real users during beta (see success criteria).

**Maya, solo maintainer (primary).** Maintains a small TypeScript library on GitHub. Releases every few weeks by tagging locally and typing release notes by hand. Has once tagged from the wrong branch. Wants a quick checklist she can trust, not a new config file to learn.

**Daniel, open-source team lead (secondary).** Leads a project with five regular contributors, two of whom can release. Wants releases to follow the same steps every time and wants to see a history of who released what.

## 6. Main Product Goals

1. **Prevent release mistakes** by running readiness checks before any release is published.
2. **Make versioning understandable** by proposing a semver bump with an explanation of why.
3. **Reduce release-notes effort** by generating a changelog draft from commits.
4. **Keep humans in control.** Nothing is published without explicit confirmation.
5. **Provide traceability** through a record of every release performed.
6. **Be easy to adopt:** usable within minutes, with no required config files in the target repository.

## 7. Core Value Proposition

> ShipSafe helps solo developers and small teams release GitHub projects with confidence by running automated pre-release safety checks and guiding the release step by step, so that mistakes are caught before a tag is ever published.

## 8. Key Product Capabilities

| Capability               | Behavior                                                                                  |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| GitHub sign-in           | Authenticate with GitHub OAuth and choose a repository                                    |
| Release readiness checks | Verify branch, clean/pushed state, CI status, and tag conflicts                           |
| Commit analysis          | Parse commit history and _report_ conventional-commit compliance (does not block commits) |
| Version proposal         | Suggest next semver bump with reasoning; user can override                                |
| Changelog draft          | Generate editable release notes grouped by change type                                    |
| Guided release           | Review, confirm, then create the tag and GitHub Release                                   |
| Release history          | Persistent record of releases, checks, and who performed them                             |

## 9. What Makes ShipSafe Different

| Existing tools (semantic-release, release-please, changesets) | ShipSafe                                                  |
| ------------------------------------------------------------- | --------------------------------------------------------- |
| Configuration-first and CI-first                              | Guided, visual, usable without setup in the target repo   |
| Often fire-and-forget automation                              | Human-approved at the final step                          |
| Focus on versioning and changelogs                            | Focus on _release safety_, plus versioning and changelogs |
| Limited visibility into past releases                         | Built-in release history and audit trail                  |

ShipSafe is **not** a replacement for those tools. It is a safety-first release workflow for people who are not ready for, or do not want, fully automated releases.

## 10. Expected Final Product Outcome

A deployed, documented web application at v1.0.0 where a user can:

1. Sign in with GitHub and select a repository.
2. Run readiness checks and see clear pass/fail results with explanations.
3. Review a proposed version and an editable changelog.
4. Confirm and publish a GitHub Release.
5. View the history of past releases.

The project itself will include public documentation, an OpenAPI (Swagger) API reference, automated tests, a CI pipeline, and a release process in which ShipSafe releases itself.

## 11. Measurable Project Success Criteria

| Criterion                                                | Target                                            |
| -------------------------------------------------------- | ------------------------------------------------- |
| Version 1.0.0 published                                  | Yes, via ShipSafe's own release flow              |
| Test coverage on core release-check and versioning logic | At least 80%                                      |
| End-to-end tests                                         | Main release flow covered with Playwright         |
| CI                                                       | Green on every merge to `main`                    |
| Workflow discipline                                      | All changes via issues and reviewed pull requests |
| Live demo deployed                                       | Yes                                               |
| Quick-start in README                                    | Under 5 minutes to first readiness check          |
| External feedback                                        | At least 3 real users or repositories tried it    |

## Non-Goals (v1)

- Not a CI/CD platform or deployment tool.
- Not a replacement for semantic-release, release-please, or changesets.
- Not a package publisher (npm, PyPI).
- GitHub only: no GitLab or Bitbucket.
- No monorepo support.
- Does not block or rewrite commits; it reports only.

## Open Decisions

- Final MVP scope and the "north star" failure to prevent (decided in PRD and MVP steps).
- How repository data is accessed (see `tech-stack.md`).
