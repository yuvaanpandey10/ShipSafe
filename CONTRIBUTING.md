# Contributing to ShipSafe

Thank you for helping improve ShipSafe. The project is pre-1.0.0; focused issues and reviewed pull requests are the preferred way to contribute.

## Before starting

1. Read the [project vision](docs/project-vision.md), [PRD](docs/prd.md), and [architecture](docs/architecture.md) for product boundaries and security invariants.
2. Follow the [development setup guide](docs/development-setup.md) to configure Node.js, pnpm, PostgreSQL, and a GitHub OAuth App.
3. Check existing issues and milestones before starting work. For a substantial change, open an issue describing the goal and acceptance criteria first.
4. Review the [Code of Conduct](CODE_OF_CONDUCT.md) and [Security Policy](SECURITY.md).

## Development workflow

- Branch from an up-to-date `main`.
- Use `type/issue-number-short-description` branch names, such as `feat/86-guided-release-review-ui`.
- Use Conventional Commit messages: `type(scope): short description`. The local Husky hook runs Commitlint; CI checks the PR title.
- Keep changes focused. Do not combine unrelated features or cleanup.
- Add or update tests for changed behavior. Never use real production GitHub credentials in tests.
- Update the OpenAPI document and relevant documentation when API behavior or architecture changes.
- Add Prisma migrations for schema changes; do not edit migrations that have already been merged.
- Never commit `.env` files, OAuth secrets, tokens, encryption keys, session cookies, or production data.

## Quality checks

Run from the repository root before opening or updating a PR:

```powershell
pnpm format:check
pnpm lint
pnpm -C apps/api db:validate
pnpm typecheck
pnpm build
pnpm test
```

The current root test command runs the API Vitest suite. Web component tests and Playwright browser tests are being added as separate quality tasks; do not claim those suites exist until the corresponding CI jobs are implemented.

## Security-sensitive changes

ShipSafe can publish Git tags and GitHub Releases. Changes to authentication, authorization, token handling, readiness checks, lifecycle transitions, idempotency, or GitHub writes require special care.

- Keep credentials server-side and encrypted at rest.
- Enforce owner scope in services and data repositories, not only in the UI.
- Validate all external input and provider responses.
- Do not add public endpoints that let a client set release lifecycle status or supply a tag SHA/release body for publication.
- Draft creation must not perform GitHub writes.
- Publish must require explicit confirmation and fresh server-side validation.
- Conflicting tags/releases must never be overwritten.
- Do not log credentials or raw sensitive provider responses.

If you discover a vulnerability, follow [SECURITY.md](SECURITY.md); do not disclose it in a public issue.

## Pull requests

- Use the repository PR template.
- Link the issue with `Closes #N` when the PR fully satisfies it.
- Describe behavior, security impact, tests run, and any remaining limitations.
- Include screenshots or a short screen recording for meaningful UI changes when possible.
- Ensure formatting, lint, typecheck, build, and tests pass in CI.
- Resolve review conversations before merge. The repository owner handles merging.

## Documentation

Documentation is part of the feature. Keep the README, setup guide, PRD, architecture, roadmap, and OpenAPI reference aligned with the code. If a decision is not yet verified, label it as planned or unverified rather than presenting it as implemented.
