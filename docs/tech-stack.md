# ShipSafe: Technology Stack

> **Status:** Draft v0.2. The stack below is the author's fixed choice. The accepted north-star check (CI status, decision D2 in `project-vision.md`) favors an API-first approach via Octokit. Final data-access architecture is confirmed in the architecture step.

## Stack Summary

| Category        | Technology                   | Role in ShipSafe                                                             |
| --------------- | ---------------------------- | ---------------------------------------------------------------------------- |
| Language        | TypeScript                   | One typed language across frontend, backend, and shared logic                |
| Frontend        | React + Tailwind CSS         | Release dashboard, readiness checks, changelog editor                        |
| Backend         | Node.js + Express.js         | REST API, release logic, GitHub integration                                  |
| Database        | PostgreSQL                   | Users, repositories, release records, check results                          |
| ORM             | Prisma                       | Typed database access and migrations                                         |
| Authentication  | GitHub OAuth                 | Sign-in and authorization to act on the user's repositories                  |
| Git integration | Simple-Git                   | Reserved for future local repository support; not required by the hosted MVP |
| GitHub API      | Octokit                      | Branches, commits, tags, CI status, creating releases                        |
| Testing         | Vitest + Playwright          | Unit/integration tests and end-to-end browser tests                          |
| CI/CD           | GitHub Actions               | Lint, test, build on every PR; release automation                            |
| Documentation   | Markdown + Swagger (OpenAPI) | Project docs and interactive API reference                                   |

## Why Each Choice Fits

**TypeScript.** Types catch mistakes at build time, which matters for a tool whose job is preventing mistakes. Shared types between frontend and backend reduce drift. It is also highly employable.

**React + Tailwind CSS.** React suits a stateful, multi-step guided flow. Tailwind speeds up consistent UI without writing much custom CSS. Both have large communities and plenty of learning material.

**Node.js + Express.js.** Same language as the frontend, a minimal and well-understood framework, and mature libraries for both Git (Simple-Git) and GitHub (Octokit). Express is deliberately simple, so architectural structure (routes, services, repositories) must be imposed by us.

**PostgreSQL + Prisma.** Release history is relational (users, repos, releases, checks), so a relational database is a natural fit. Prisma provides type-safe queries and versioned migrations, which also gives good material to document.

**GitHub OAuth.** Developers already have GitHub accounts, and OAuth gives the access ShipSafe needs without handling passwords.

**Simple-Git and Octokit.** They cover two different layers: Simple-Git wraps the local `git` command; Octokit talks to GitHub's remote API.

**Vitest + Playwright.** Vitest is fast and TypeScript-friendly for unit and integration tests. Playwright covers the full user flow in a real browser.

**GitHub Actions.** Lives next to the code, is free for public repositories, and lets ShipSafe release itself.

**Markdown + Swagger.** Markdown keeps docs in the repo and reviewable in pull requests. Swagger (OpenAPI) produces an interactive, always-current API reference.

## Tooling Decisions

- **Frontend build tool.** Vite
- **Package manager.** pnpm
- **Linting.** ESLint
- **Formatting.** Prettier
- **Input validation.** Zod
- **Repository structure.** pnpm monorepo

## Key Architectural Question (Open)

> **Where does the Git repository live when ShipSafe runs?**

Simple-Git operates on a repository on disk. A hosted web app does not have the user's local repository. Options to evaluate:

| Option                   | Description                                                                                            | Trade-offs                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| **A. API-first**         | Use Octokit to read commits, branches, tags, and CI status directly from GitHub; no clone              | Simplest and safest to host; Simple-Git becomes minor or unnecessary |
| **B. Ephemeral clone**   | Backend clones the repository into a temporary directory, analyzes it with Simple-Git, then deletes it | Full Git access; costs disk, time, and security care                 |
| **C. Local/self-hosted** | User runs ShipSafe on their own machine, pointing at a local repository                                | Uses Simple-Git naturally; harder demo and distribution              |

**Working hypothesis (to be confirmed):** start with Option A for most checks, and add Option B only where Octokit cannot answer a question. This decision will be recorded in an Architecture Decision Record (ADR) in the architecture step.

## Security Considerations

- Request the **minimum GitHub OAuth scopes** required.
- Store access tokens **encrypted**; never log them.
- Keep secrets in environment variables, never in the repository.
- Validate all input and sanitize anything passed to Git commands.
- Require explicit user confirmation before any write action (tag, release).

## Supporting Tooling (Proposed, Not Yet Decided)

| Need                   | Candidate                                            | Decision point           |
| ---------------------- | ---------------------------------------------------- | ------------------------ |
| Frontend build tool    | Vite                                                 | Architecture step        |
| Package manager        | pnpm or npm                                          | Architecture step        |
| Linting and formatting | ESLint + Prettier                                    | Git/GitHub workflow step |
| Input validation       | Zod                                                  | Architecture step        |
| Repository layout      | Single repo, separate `client` and `server` packages | Architecture step        |
| Hosting                | To be decided                                        | Roadmap step             |

## Risks and Mitigations

| Risk                                         | Mitigation                                                                  |
| -------------------------------------------- | --------------------------------------------------------------------------- |
| Scope creep from a large feature set         | Strict MVP definition; non-goals documented                                 |
| GitHub API rate limits                       | Cache responses; use conditional requests                                   |
| Express has no built-in structure            | Adopt a layered structure (routes, services, data access)                   |
| E2E tests with real GitHub OAuth are fragile | Mock GitHub in tests; use a dedicated test repository for a few smoke tests |
