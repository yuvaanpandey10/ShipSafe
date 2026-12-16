# ShipSafe

> A safety-first GitHub release workflow: verify readiness, review a version and changelog, then publish only after explicit human confirmation.

**Project status:** Active development. The backend release lifecycle, safe publish orchestration, and owner-scoped release history are implemented. The guided review and confirmation interface is being completed in [#86](https://github.com/yuvaanpandey10/ShipSafe/issues/86). ShipSafe is not yet a production-ready hosted service.

## What ShipSafe does

ShipSafe helps maintainers avoid common release mistakes by guiding them through one deliberate workflow:

1. Sign in with GitHub and select a repository where they can publish.
2. Check CI status, branch, exact commit, tag availability, and changes since the previous release.
3. Analyze Conventional Commits and propose a semantic version.
4. Review and edit generated release notes.
5. Acknowledge required warnings and explicitly confirm publication.
6. Inspect owner-scoped release history and saved review details.

**Safety invariant:** ShipSafe must not create a Git tag or GitHub Release until the signed-in user explicitly confirms. The server revalidates the saved release intent immediately before GitHub writes. Blocking readiness failures prevent publication; retries use the saved idempotent intent.

## Current implementation

- GitHub OAuth sign-in and server-side sessions.
- Encrypted GitHub access tokens; tokens are never sent to the browser.
- Owner-scoped repository selection and release records.
- Readiness checks and re-checks against live GitHub data.
- Conventional Commit analysis, semantic-version proposals, and editable changelog drafts.
- Persistent release lifecycle, idempotent tag/release creation, and partial-failure recovery.
- Owner-scoped release history and detail views.
- OpenAPI reference at `/docs`.

The final guided review UI is in progress. Playwright end-to-end coverage, production deployment, and deployment/operations runbooks remain planned work; see [the roadmap](docs/roadmap.md) and issues [#85](https://github.com/yuvaanpandey10/ShipSafe/issues/85) and [#88](https://github.com/yuvaanpandey10/ShipSafe/issues/88).

## Technology

TypeScript, React 19, Vite, Tailwind CSS 4, Node.js, Express 5, PostgreSQL, Prisma 7, Octokit, Zod, Vitest, pnpm, and GitHub Actions.

## Documentation

- [Project vision](docs/project-vision.md)
- [Product requirements](docs/prd.md)
- [Architecture and security boundaries](docs/architecture.md)
- [Technology stack](docs/tech-stack.md)
- [Development setup](docs/development-setup.md)
- [Roadmap](docs/roadmap.md)
- [Git and GitHub workflow](docs/git-workflow.md)
- [Contributing](CONTRIBUTING.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Security Policy](SECURITY.md)
- [Project management](docs/project-management.md)

## Development

See [Development setup](docs/development-setup.md) for prerequisites, PostgreSQL, GitHub OAuth configuration, environment variables, migrations, and local run commands.

## Security

Do not use a production GitHub account or valuable repository for early testing. Use a dedicated test repository. Never commit `.env`, OAuth credentials, access tokens, or encryption keys. See [SECURITY.md](SECURITY.md) for responsible vulnerability reporting. Do not post undisclosed security issues publicly.

## License

[MIT](LICENSE)
