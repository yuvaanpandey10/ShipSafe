import type { ReadinessCheckResult } from "./readiness-check.js";

export interface ChangesSinceReleaseSnapshot {
  readonly commitsSincePreviousRelease: number | null | undefined;
  readonly firstRelease?: boolean;
}

/**
 * Ensures at least one commit exists since the previous release.
 * Missing or invalid commit-count context is blocking and can never pass.
 */
export function evaluateChangesSinceRelease(
  snapshot: ChangesSinceReleaseSnapshot,
): ReadinessCheckResult {
  const { commitsSincePreviousRelease, firstRelease = false } = snapshot;

  if (
    typeof commitsSincePreviousRelease !== "number" ||
    !Number.isSafeInteger(commitsSincePreviousRelease) ||
    commitsSincePreviousRelease < 0
  ) {
    return {
      id: "changes-since-release",
      status: "fail",
      severity: "blocking",
      message:
        "Commit count information is missing or invalid. Verify the commit history for this release.",
      acknowledgmentRequired: false,
    };
  }

  if (commitsSincePreviousRelease === 0) {
    return {
      id: "changes-since-release",
      status: "fail",
      severity: "blocking",
      message:
        firstRelease
          ? "The default branch has no commits. Add at least one commit before the first release."
          : "No commits have been made since the previous release. Add at least one commit before releasing.",
      acknowledgmentRequired: false,
    };
  }

  return {
    id: "changes-since-release",
    status: "pass",
    severity: "blocking",
    message: firstRelease
      ? "At least one commit exists on the default branch for the first release."
      : "At least one commit exists since the previous release.",
    acknowledgmentRequired: false,
  };
}
