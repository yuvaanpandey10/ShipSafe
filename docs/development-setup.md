# Development setup

This guide runs ShipSafe locally on Windows, macOS, or Linux. Commands below use PowerShell where shell syntax differs.

## 1. Prerequisites

- Node.js 24 (the repository pins this in `.nvmrc`; Node.js 22 or newer is required by the root package).
- Corepack and pnpm 12.29.0.
- PostgreSQL 16 or a compatible PostgreSQL service.
- A GitHub OAuth App for local development.

Enable Corepack and activate the locked package-manager version:

```powershell
corepack enable
corepack prepare pnpm@12.29.0 --activate
node --version
pnpm --version
```

## 2. Create a database

Create an empty PostgreSQL database and keep its connection string private. For a hosted PostgreSQL provider, use the provider's direct connection string for Prisma migrations unless the provider explicitly documents a compatible pooled migration connection.

## 3. Configure GitHub OAuth

Create a GitHub OAuth App under GitHub Settings → Developer settings → OAuth Apps.

For local development use:

- Homepage URL: `http://localhost:5173`
- Authorization callback URL: `http://localhost:3000/auth/github/callback`

The current OAuth scope is `public_repo`. It is intended for public-repository access; private-repository support is not part of the current MVP. Never paste client secrets into issues, pull requests, chat, or source control.

## 4. Configure environment variables

Copy `apps/api/.env.example` to `apps/api/.env` and fill in the values:

```powershell
Copy-Item apps/api/.env.example apps/api/.env
```

Required variables:

| Variable               | Purpose                                                   |
| ---------------------- | --------------------------------------------------------- |
| `DATABASE_URL`         | PostgreSQL connection string                              |
| `GITHUB_CLIENT_ID`     | OAuth App client ID                                       |
| `GITHUB_CLIENT_SECRET` | OAuth App client secret                                   |
| `TOKEN_ENCRYPTION_KEY` | Exactly 32 cryptographically random bytes, base64 encoded |

Generate an encryption key with Node's cryptographic random generator:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Copy the output into `TOKEN_ENCRYPTION_KEY`. Do not reuse a sample key or commit the populated `.env` file.

Optional local defaults are `NODE_ENV=development`, `PORT=3000`, `API_BASE_URL=http://localhost:3000`, `WEB_BASE_URL=http://localhost:5173`, and `TRUST_PROXY_HOPS=0`. Keep proxy hops at zero for direct local development.

## 5. Install, generate Prisma client, and migrate

Run from the repository root:

```powershell
pnpm install --frozen-lockfile
pnpm -C apps/api db:generate
pnpm -C apps/api db:migrate
```

Review migration output. Never point development migrations at a production database.

## 6. Start the API and web app

Open two terminals at the repository root.

Terminal 1:

```powershell
pnpm -C apps/api dev
```

Terminal 2:

```powershell
pnpm -C apps/web dev
```

Open `http://localhost:5173`. The Vite development server proxies `/api` and `/auth` to `http://localhost:3000`. Check API health at `http://localhost:3000/health` and the API reference at `http://localhost:3000/docs`.

## 7. Verify changes

Run from the repository root:

```powershell
pnpm format:check
pnpm lint
pnpm -C apps/api db:validate
pnpm typecheck
pnpm build
pnpm test
```

The workspace test command runs the API and web Vitest suites. Enforce the API core-domain coverage threshold with `pnpm -C apps/api test:coverage` (80% statements, branches, functions, and lines). Run the browser-level Playwright suite separately with `pnpm --filter @shipsafe/web test:e2e`. See [End-to-end testing](e2e-testing.md) for browser installation, deterministic fixtures, and CI details.

## Troubleshooting

- **Invalid configuration:** check that all required variables are set. The API reports variable names and validation messages, never the values.
- **OAuth callback mismatch:** the callback URL in the GitHub OAuth App must exactly match `http://localhost:3000/auth/github/callback`.
- **Database connection failure:** verify PostgreSQL is running, the database exists, and `DATABASE_URL` is valid.
- **Encryption key rejected:** generate exactly 32 random bytes and base64 encode them using the command above.
- **Browser cannot reach API:** keep both dev servers running and verify the Vite proxy target is port 3000.
- **GitHub rate limit:** wait for the provider reset; do not retry in a tight loop.

## Security notes

Use a dedicated test repository. Do not test recovery behavior against a valuable production repository. Keep local secrets out of Git, rotate any credential that may have been exposed, and use HTTPS plus a reviewed trusted-proxy configuration for deployed environments.
