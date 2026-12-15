import type { ReadinessCheckResult } from "./readiness-check.js";

export interface ChangesSinceReleaseSnapshot {
  readonly commitsSincePreviousRelease: number | null | undefined;
}

/**
 * Ensures at least one commit exists since the previous release.
 * Missing or invalid commit-count context is blocking and can never pass.
 */
export function evaluateChangesSinceRelease(
  snapshot: ChangesSinceReleaseSnapshot,
): ReadinessCheckResult {
  const { commitsSincePreviousRelease } = snapshot;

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
        "Commit count information is missing or invalid. Verify the commits since the previous release.",
      acknowledgmentRequired: false,
    };
  }

  if (commitsSincePreviousRelease === 0) {
    return {
      id: "changes-since-release",
      status: "fail",
      severity: "blocking",
      message:
        "No commits have been made since the previous release. Add at least one commit before releasing.",
      acknowledgmentRequired: false,
    };
  }

  return {
    id: "changes-since-release",
    status: "pass",
    severity: "blocking",
    message: "At least one commit exists since the previous release.",
    acknowledgmentRequired: false,
  };
}
