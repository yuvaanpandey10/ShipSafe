# ShipSafe

> A safety-first GitHub release workflow: verify readiness, review a version and changelog, then publish only after explicit human confirmation.

**Project status:** Active development. The guided release review, confirmation flow, release history, and browser-level regression tests are implemented. A public Render free-tier demo is deployed; it is not a production-ready hosted service. Production-grade backup/restore and monitoring controls remain incomplete.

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
- Vitest API-client/component coverage and Playwright browser regression coverage.

## Hosted demo and production boundary

The public demonstration deployment is hosted on Render at [shipsafe-demo-96zh.onrender.com](https://shipsafe-demo-96zh.onrender.com). It uses a separate Neon demo database and Render's free web-service plan. Free services may sleep when idle, the API runs as a single instance, and the filesystem is ephemeral.

This demo is not a production-ready hosted service. Provider-managed database backup/restore and restore drills have not been verified, and monitoring alert delivery is only partially verified. Do not store critical data or rely on production-grade recovery or uptime. See [the deployment guide](docs/deployment.md), [operations runbook](docs/operations-runbook.md), and [implementation security review](docs/security-review.md).

## GitHub permissions

The current GitHub OAuth App requests the `public_repo` scope. This permits read/write access to public repository resources; it is not read-only access or a fine-grained per-repository permission grant. ShipSafe needs write access to create tags and GitHub Releases after explicit confirmation. Private repositories are not supported by this MVP. Review the requested permissions before authorizing ShipSafe, and use a dedicated test repository for evaluation.

## Technology

TypeScript, React 19, Vite, Tailwind CSS 4, Node.js, Express, PostgreSQL, Prisma, Octokit, Zod, Vitest, Playwright, pnpm, and GitHub Actions.

## Documentation

- [ShipSafe user guide](docs/user-guide.md) — first-time setup, step-by-step release workflow, and troubleshooting.
- [Project vision](docs/project-vision.md)
- [Product requirements](docs/prd.md)
- [Architecture and security boundaries](docs/architecture.md)
- [Technology stack](docs/tech-stack.md)
- [Development setup](docs/development-setup.md)
- [End-to-end testing](docs/e2e-testing.md)
- [Deployment guide](docs/deployment.md)
- [Operations runbook](docs/operations-runbook.md)
- [Implementation security review](docs/security-review.md)
- [Roadmap](docs/roadmap.md)
- [Git and GitHub workflow](docs/git-workflow.md)
- [Contributing](CONTRIBUTING.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Security Policy](SECURITY.md)
- [Project management](docs/project-management.md)

## Development

See [Development setup](docs/development-setup.md) for prerequisites, PostgreSQL, GitHub OAuth configuration, environment variables, migrations, and local run commands.

Run the verification suite from the repository root:

```powershell
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm -C apps/api db:generate
pnpm -C apps/api db:validate
pnpm typecheck
pnpm build
pnpm test
pnpm --filter @shipsafe/web exec playwright install chromium
pnpm --filter @shipsafe/web test:e2e
```

## Security

Do not use a production GitHub account or valuable repository for early testing. Use a dedicated test repository. Never commit `.env`, OAuth credentials, access tokens, or encryption keys. See [SECURITY.md](SECURITY.md) for responsible vulnerability reporting and [the implementation security review](docs/security-review.md) for current controls and pre-deployment gaps.

## License

[MIT](LICENSE)
