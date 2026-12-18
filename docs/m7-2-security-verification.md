# M7.2 security and dependency verification

**Review date:** 2026-12-18  
**Repository baseline:** `bb9f9b306a331bff8f9368f2a9995d4c7bf82012` (`main`)  
**Review scope:** Committed pnpm dependency graph, repeatable CI audit, dependency override, first-release readiness defect, and security regression coverage.  
**Review type:** Repository and CI evidence review. This is not an independent penetration test, external security audit, or production certification.

## Result

The committed dependency audit is clean, the CI audit is repeatable, the `effect` override resolves to the intended version, and the first-release readiness defect recorded during the initial M7.2 test has been fixed with regression coverage. The current main CI run passes.

**One verification item remains open:** the connected GitHub integration cannot read the repository Dependabot alerts endpoint. The latest available direct maintainer report says there were no open alerts on 2026-12-17, but that status could not be independently refreshed for this record. Do not interpret this limitation as proof that the current alert list is empty. M7.2 should remain open until the maintainer refreshes the GitHub Security → Dependabot alerts view and records the result (or records each alert and disposition).

## 1. Complete lockfile audit

- Audited source: committed workspace `pnpm-lock.yaml` on `main`.
- CI command: `pnpm audit --audit-level=low`.
- Latest verified run: [CI run #321](https://github.com/yuvaanpandey10/ShipSafe/actions/runs/50296105247), on `bb9f9b306a331bff8f9368f2a9995d4c7bf82012`.
- Exact output: **No known vulnerabilities found**.
- The command runs after `pnpm install --frozen-lockfile` and before formatting, lint, typecheck, build, schema validation, tests, coverage, and browser E2E. It audits the complete workspace lockfile, including transitive and development dependencies, at the configured low threshold.
- CI run #321 completed successfully. Its test summary reported 39 API test files / 456 API tests passed and 4 web test files / 21 web tests passed; core-domain coverage and browser E2E steps also succeeded.

This is registry advisory evidence at the time of the run. It does not prove the absence of undisclosed vulnerabilities or replace an independent security assessment.

## 2. Dependabot alerts and advisories

- The maintainer reported checking GitHub Security → Dependabot alerts on 2026-12-17 and finding no open alerts in [issue #108](https://github.com/yuvaanpandey10/ShipSafe/issues/108).
- The current GitHub connector rejects the repository Dependabot alerts API endpoint, so an alert-by-alert refresh could not be performed for this record.
- No alert count, severity distribution, package list, affected range, or fixed version is inferred from the inaccessible endpoint.

**Required close-out:** refresh the repository's Dependabot alerts page with the maintainer's authorized GitHub session. If empty, record the check date and zero open alerts. If alerts exist, record package, severity, dependency path, affected range, fixed version, and disposition; remediate exploitable High/Critical findings and document any Moderate exception.

## 3. `effect` dependency override

The workspace declares:

```yaml
overrides:
  effect@3.20.0: 3.22.1
```

The committed lockfile contains the override selector and resolves the package entry to `effect@3.22.1`; there is no resolved `effect@3.20.0` package entry. The maintainer's recorded `pnpm why effect -r` output in issue #108 also reported only `effect@3.22.1` in the effective workspace dependency tree.

## 4. First-release readiness defect found during M7.2 testing

The initial sandbox test recorded a blocking `changes-since-release` readiness result when the repository had no prior GitHub Release. The finding and fail-closed requirements are documented in the 2026-12-17 comment on issue #108.

The defect was fixed in [PR #110](https://github.com/yuvaanpandey10/ShipSafe/pull/110), merged as `35d2b94a994b13a7d5e5909a5f669c3dc6dcfb12`:

- If no previous GitHub Release exists, readiness reads the repository's default-branch commit history and uses its actual commit count.
- For subsequent releases, comparison remains anchored to the latest published release tag.
- Empty first-release history remains a blocking failure; missing or invalid history is not treated as a pass.
- Regression tests cover a first release with real commits passing and an empty default branch remaining blocked.

The current `main` implementation retains this behavior in `apps/api/src/services/readiness-service.ts` and `apps/api/src/domain/changes-since-release-check.ts`. The current readiness-service tests include both first-release outcomes. The M7.1 verification record separately documents the successful dedicated sandbox publish/reload/recovery evidence after the fix. No production repository publish test or product release was performed.

## 5. Security regression review

The implementation and regression evidence for the following areas is recorded in [security-review.md](security-review.md) and [issue #108](https://github.com/yuvaanpandey10/ShipSafe/issues/108):

| Area | Verified control / regression evidence |
| --- | --- |
| CSRF | Cookie-authenticated unsafe API requests and logout validate Origin or same-origin Referer; missing, malformed, null, and untrusted origins are rejected. |
| Authenticated API limits | Selected expensive authenticated operations are rate-limited per validated user ID; process-local limitations are documented. |
| Token encryption/key rotation | Versioned AES-256-GCM ciphertexts use key IDs; bounded operator-run rotation uses conditional updates and safe aggregate reporting. |
| Graceful shutdown | SIGTERM/SIGINT use bounded single-process draining, track in-flight work/publishing, stop the session-purge scheduler, and disconnect Prisma. |

The CI test suite passed on the current main baseline in run #321. Deployment requirements and limitations remain as documented in the security review: one API instance only, operator-managed key provisioning/rotation and retention, host drain configuration, and no built-in production backup/monitoring controls. This review does not certify production readiness.

## 6. CI evidence

[CI run #321](https://github.com/yuvaanpandey10/ShipSafe/actions/runs/50296105247) on `bb9f9b306a331bff8f9368f2a9995d4c7bf82012` completed successfully. The `Verify` job passed frozen install, dependency audit, formatting, lint, Prisma generation and schema validation, typecheck, build, tests, core-domain coverage, Playwright Chromium installation, and browser E2E. The PR-title job was skipped for this push event as expected.

## 7. Remaining close-out

- [x] Complete committed lockfile audit at low severity threshold.
- [x] Repeatable CI dependency audit is enforced in `.github/workflows/ci.yml`.
- [x] `effect@3.20.0` override resolves to `3.22.1`.
- [x] First-release readiness defect is fixed and regression-tested.
- [x] CSRF, authenticated API limits, token key rotation, and graceful-shutdown regressions reviewed.
- [x] Full current-main CI passes.
- [ ] Refresh the Dependabot alerts page and record the current alert-by-alert disposition.

Do not mark M7.2 complete until the final Dependabot check is refreshed and recorded. Do not proceed to M7.3, deployment, or product release as part of this verification.
