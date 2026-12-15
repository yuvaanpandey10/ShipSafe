import type { ReadinessCheckResult } from "./readiness-check.js";

export interface ReleaseBranchSnapshot {
  readonly releaseBranch: string | null;
  readonly defaultBranch: string | null;
}

/**
 * Ensures a release targets the repository's default branch.
 * Incomplete branch context is blocking and can never pass.
 */
export function evaluateReleaseBranch(snapshot: ReleaseBranchSnapshot): ReadinessCheckResult {
  const { releaseBranch, defaultBranch } = snapshot;

  if (!releaseBranch?.trim() || !defaultBranch?.trim()) {
    return {
      id: "release-branch",
      status: "fail",
      severity: "blocking",
      message: "Release branch information is incomplete. Verify both branches before releasing.",
      acknowledgmentRequired: false,
    };
  }

  if (releaseBranch !== defaultBranch) {
    return {
      id: "release-branch",
      status: "fail",
      severity: "blocking",
      message:
        "The release must target the repository's default branch. Switch to the default branch before releasing.",
      acknowledgmentRequired: false,
    };
  }

  return {
    id: "release-branch",
    status: "pass",
    severity: "blocking",
    message: "The release targets the repository's default branch.",
    acknowledgmentRequired: false,
  };
}
