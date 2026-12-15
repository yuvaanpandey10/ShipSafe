import type { ReadinessCheckResult } from "./readiness-check.js";

export interface LatestReleaseCommitSnapshot {
  readonly releaseCommitSha: string | null;
  readonly defaultBranchHeadSha: string | null;
}

/**
 * Ensures a release targets the latest commit on the default branch.
 * Incomplete commit context is blocking and can never pass.
 */
export function evaluateLatestReleaseCommit(
  snapshot: LatestReleaseCommitSnapshot,
): ReadinessCheckResult {
  const { releaseCommitSha, defaultBranchHeadSha } = snapshot;

  if (!releaseCommitSha?.trim() || !defaultBranchHeadSha?.trim()) {
    return {
      id: "latest-release-commit",
      status: "fail",
      severity: "blocking",
      message:
        "Commit information is incomplete. Verify the release commit and default branch HEAD before releasing.",
      acknowledgmentRequired: false,
    };
  }

  if (releaseCommitSha !== defaultBranchHeadSha) {
    return {
      id: "latest-release-commit",
      status: "fail",
      severity: "blocking",
      message:
        "The release must target the latest commit on the default branch. Update the release commit before continuing.",
      acknowledgmentRequired: false,
    };
  }

  return {
    id: "latest-release-commit",
    status: "pass",
    severity: "blocking",
    message: "The release targets the latest commit on the default branch.",
    acknowledgmentRequired: false,
  };
}
