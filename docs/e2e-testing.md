# End-to-end testing

ShipSafe uses Playwright to exercise the React/Vite application in Chromium.
The suite uses deterministic API fixtures intercepted by Playwright. It does
not contact GitHub, publish tags or releases, access a production database, or
require OAuth credentials.

## Prerequisites

- Node.js version pinned by `.nvmrc`.
- The pnpm version pinned in the `packageManager` field of `package.json`.
- Dependencies installed from the repository root:

```powershell
pnpm install --frozen-lockfile
```

## Install the browser

```powershell
pnpm --filter @shipsafe/web exec playwright install chromium
```

On Linux, add `--with-deps` to install system libraries.

## Run the suite

```powershell
pnpm --filter @shipsafe/web test:e2e
```

## Continuous integration

CI installs Chromium with `--with-deps` and runs the same command after the
unit tests. The job timeout is 20 minutes to allow for browser installation.
