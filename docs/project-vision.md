# ShipSafe: Project Vision

**Status:** Product direction accepted; external research validation remains open. Personas below are illustrative and must not be presented as user research.

## Accepted product decisions

| Decision          | Choice                                                                    | Rationale                                                                                                   |
| ----------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Primary problem   | Prevent unsafe GitHub releases, especially while CI is failing or running | This is the highest-impact failure that can be checked through GitHub APIs                                  |
| Product shape     | Hosted, API-first web application                                         | No local clone or execution of untrusted repository code is required                                        |
| Initial provider  | GitHub only                                                               | Keeps authentication, permissions, CI, tags, and releases within one provider                               |
| Initial access    | GitHub OAuth with `public_repo` scope                                     | Deliberately limited first release; private-repository support needs a separate permission decision         |
| Final authority   | Human confirmation                                                        | No automated release is allowed to bypass the maintainer's final review                                     |
| Release intent    | Persisted, owner-scoped record                                            | Enables idempotency, audit history, and recovery after partial failure                                      |
| Local Git support | Deferred                                                                  | A hosted service does not have the user's working tree; local checks would require a different product mode |

## Research validation

No external research evidence is currently recorded in this repository. The original research table contained placeholder URLs and findings; those have intentionally not been represented as completed research. Before claiming product-market validation, add dated links to primary maintainer discussions and summarize the specific release failure or workflow pain each source demonstrates.

## 1. Product overview

ShipSafe helps developers release software from GitHub repositories safely and consistently. It analyzes repository state and commit history, then guides the maintainer through:

1. **Check** whether the exact release target is safe.
2. **Review** a proposed semantic version and editable changelog.
3. **Confirm** and publish a Git tag and GitHub Release.
4. **Record** the release attempt and its outcome for later inspection.

ShipSafe is for maintainers who currently release manually and want a trustworthy checklist without adopting a fully automated release pipeline.

## 2. Problem

Manual releases involve many small steps that are easy to get wrong: selecting the wrong branch or commit, releasing while CI is failing, choosing an incorrect version, publishing poor release notes, or losing the history of what was released.

A release can be difficult to reverse after consumers have fetched its tag or artifacts. ShipSafe aims to catch preventable errors before publication and preserve a clear audit trail.

## 3. Target users

- **Primary:** solo developers and small-team maintainers who publish releases manually.
- **Secondary:** open-source maintainers who want repeatable release checks and a history of releases performed through ShipSafe.

The personas in this document are hypotheses for usability testing, not evidence that these groups have been interviewed.

## 4. Value proposition

> ShipSafe helps maintainers release GitHub projects with confidence by checking release readiness and guiding them through a human-approved publication, so that preventable mistakes are caught before a tag is created.

## 5. Product boundaries for v1

ShipSafe is not a CI/CD platform, package publisher, Git hosting provider, or replacement for semantic-release, release-please, or changesets. It does not rewrite commits or block development work. The initial release supports GitHub only and does not promise monorepo or team-role workflows.

## 6. Expected v1 outcome

A deployed and documented application where a user can sign in, select a repository, run readiness checks, review commit analysis/version/changelog, explicitly confirm a safe GitHub Release, and inspect the resulting release history.

The v1 outcome also requires automated tests, a complete OpenAPI reference, reproducible setup documentation, a CI pipeline, and a successful self-release using ShipSafe.

## 7. Success measures

- A v1.0.0 GitHub Release published through ShipSafe.
- At least 80% coverage of core readiness/version/changelog logic.
- Playwright coverage of the main release journey.
- Green CI on every merge to `main`.
- A live demo with documented setup and operational guidance.
- Feedback from at least three real users or repositories.

These are targets, not claims of current completion.


## 8. GitHub authorization and trust disclosure

The current OAuth App requests `public_repo`. This is a public-repository scope with read/write access; it is not read-only and is not a fine-grained per-repository grant. ShipSafe uses the authorized account to inspect repository/release state and, only after explicit user confirmation plus fresh server-side checks, create a Git tag and GitHub Release. Private repositories are outside the current MVP scope. The sign-in experience and README should state these facts before the user authorizes access.

## 9. User feedback and validation status

Personas and simulated reviews are hypotheses used to identify usability risks. They are not interviews, independent user tests, or product-market evidence. The success measure of feedback from at least three real users or repositories remains open until three independent people complete a task and provide their own observations. Record date, task, non-sensitive context, feedback, and resulting action without inventing quotes or outcomes.
