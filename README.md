# ShipSafe

> Safety-first GitHub release workflow: readiness checks, version proposals, and changelogs with human approval.

**Status:** Early development (milestone M0, project setup). Not usable yet.

## What is ShipSafe?

ShipSafe is an open-source web app that guides developers through a safe GitHub release. It checks whether a repository is ready to release, proposes a semantic version and a changelog from commit history, and publishes a GitHub Release only after explicit human confirmation.

**Core rule:** never release while CI is failing or still running.

## Planned features (v1.0.0)

- Sign in with GitHub
- Release readiness checks (CI status, default branch, latest commit, tag conflicts)
- Conventional Commit analysis
- Semantic version proposal
- Editable changelog draft
- Guided, confirmed release publishing
- Release history

See the full [Product Requirements](docs/prd.md).

## Tech stack

TypeScript, React, Tailwind CSS, Node.js, Express, PostgreSQL, Prisma, Octokit, Vitest, Playwright, GitHub Actions. Details in [docs/tech-stack.md](docs/tech-stack.md).

## Documentation

- [Project vision](docs/project-vision.md)
- [Product requirements](docs/prd.md)
- [Architecture](docs/architecture.md)
- [Tech stack](docs/tech-stack.md)
- [Roadmap](docs/roadmap.md)
- [Git and GitHub workflow](docs/git-workflow.md)

## Getting started

Setup instructions will be added as the project develops.

## License

[MIT](LICENSE)
