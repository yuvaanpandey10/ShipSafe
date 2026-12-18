# M7.1 release-candidate verification record

**Verification date:** 2026-12-18  
**Scope:** Feature freeze, final defect/security review, and dedicated sandbox publish/recovery verification.  
**Frozen application candidate:** `327713485cee35d7cfaefd2e81b19fb7f5efb1ee` (PR #127 merge).  
**PR validation head:** `1b96d7241ce2c28f2c5f185e8365ff2572b898e7`.

## Result

M7.1 acceptance criteria are satisfied by the maintainer's recorded UI verification, the merged implementation and regression tests, and successful CI on the frozen candidate. This is a historical verification record for that candidate; it does not assert that the later current `main` commit is the same release candidate or that production v1.0.0 has been published.

## Acceptance evidence

### 1. Feature freeze declared

The maintainer declared the v1.0.0 feature freeze in the M7.1 issue progress update on 2026-12-17. New feature work was deferred while release gates were being completed.

### 2. Open issues and known defects triaged

The 2026-12-18 M7.1 verification refresh recorded zero open pull requests and only the planned M7 gate issues (#116–#120) as open. No separate open bug/implementation issue was identified at that checkpoint. The known deployment/operations limitations are documented in [the security review](security-review.md) and [operations runbook](operations-runbook.md); they are not represented as completed production controls.

### 3. Final security and defect review recorded

- The implementation security review is recorded in [security-review.md](security-review.md). It explicitly describes its scope and limitations and records the implemented controls and remaining operational risks.
- Dependency and security regression evidence is recorded in [issue #108](https://github.com/yuvaanpandey10/ShipSafe/issues/108): `pnpm audit --audit-level=low`, maintainer-reported Dependabot status, resolved `effect@3.22.1`, and regression review for CSRF, authenticated API rate limits, encryption-key rotation, and graceful shutdown.
- The API test suite was reported as 443/443 passing in that review.
- This was an implementation review, not an independent penetration test or production certification.

### 4. Full CI passed on the frozen candidate

- PR #127 validation: [workflow run](https://github.com/yuvaanpandey10/ShipSafe/actions/runs/50245167950) — `Verify` and `PR title` both succeeded on PR head `1b96d7241ce2c28f2c5f185e8365ff2572b898e7`.
- Frozen-candidate merge commit: `327713485cee35d7cfaefd2e81b19fb7f5efb1ee`.
- Post-merge push CI: [workflow run](https://github.com/yuvaanpandey10/ShipSafe/actions/runs/50245463742) — `Verify` succeeded. `PR title` was skipped because this was a push event, as expected.

### 5. Dedicated sandbox end-to-end publish and recovery verification

All live publish verification used the dedicated `yuvaanpandey10/shipsafe-sandbox` repository, not the ShipSafe production repository.

- Published sandbox release [v0.1.0](https://github.com/yuvaanpandey10/shipsafe-sandbox/releases/tag/v0.1.0).
- Published sandbox release [v0.1.1](https://github.com/yuvaanpandey10/shipsafe-sandbox/releases/tag/v0.1.1).
- Maintainer UI verification recorded that after reload the dashboard had no repository selected; Release History showed both releases; opening v0.1.1 displayed its release details, GitHub link, saved changelog, and readiness snapshot.
- Earlier maintainer UI evidence recorded saved-draft persistence, Resume/recovery UI, and a successful readiness re-check before publishing.
- The maintainer inspected the merged publish-service regression suite. It verifies that retrying an already-published record performs no additional GitHub writes, and that a lost GitHub response is recovered without creating a second GitHub Release. It also covers recovery of a matching tag and refusal of conflicting tags/releases.
- The sandbox Releases endpoint was rechecked during this record update and returned exactly the two published, non-draft, non-prerelease releases listed above.

The retry/recovery behavior was verified through the automated service regression tests and the unique sandbox release records. No extra live retry or duplicate publish was triggered, avoiding an unnecessary external write.

## Explicit exclusions

- No production `v1.0.0` tag or GitHub Release was created.
- No production repository publish test was performed.
- No production database or user data was changed.
- This record does not claim that hosting, monitoring, backups, restore drills, or multi-instance operation are configured.

## Source issue

Detailed dated maintainer verification and recovery evidence: [M7.1 issue #116](https://github.com/yuvaanpandey10/ShipSafe/issues/116). Dependency/security evidence: [issue #108](https://github.com/yuvaanpandey10/ShipSafe/issues/108).
