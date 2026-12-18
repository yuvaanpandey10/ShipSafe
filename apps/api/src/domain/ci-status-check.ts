import type { ReadinessCheckResult } from "./readiness-check.js";

export type GitHubCheckRunStatus =
  "queued" | "in_progress" | "completed" | "waiting" | "requested" | "pending";

export type GitHubCommitStatusState = "pending" | "success" | "failure" | "error";

export interface CiCheckRun {
  readonly status: GitHubCheckRunStatus;
  /** GitHub supplies a conclusion only after a check run has completed. */
  readonly conclusion: string | null;
}

export interface CiCommitStatus {
  readonly state: GitHubCommitStatusState;
}

export interface CiStatusSnapshot {
  readonly checkRuns: readonly CiCheckRun[];
  readonly commitStatuses: readonly CiCommitStatus[];
}

const RUNNING_STATUSES = new Set<GitHubCheckRunStatus>([
  "queued",
  "in_progress",
  "waiting",
  "requested",
  "pending",
]);

/**
 * Evaluates all CI signals reported for one exact commit.
 *
 * A commit is ready only when every reported check/status has succeeded.
 * Missing CI is a warning requiring explicit user acknowledgment; in-progress,
 * failed, cancelled, skipped, or otherwise non-successful results are blocking.
 */
export function evaluateCiStatus(snapshot: CiStatusSnapshot): ReadinessCheckResult {
  const { checkRuns, commitStatuses } = snapshot;
  const resultCount = checkRuns.length + commitStatuses.length;

  if (resultCount === 0) {
    return {
      id: "ci-status",
      status: "warn",
      severity: "warning",
      message:
        "No CI results were found for this commit. Continue only if you have verified the change yourself.",
      acknowledgmentRequired: true,
    };
  }

  const hasFailure =
    commitStatuses.some(({ state }) => state === "failure" || state === "error") ||
    checkRuns.some(
      ({ status, conclusion }) =>
        status === "completed" && conclusion !== "success" && conclusion !== "skipped",
    );

  if (hasFailure) {
    return {
      id: "ci-status",
      status: "fail",
      severity: "blocking",
      message:
        "One or more CI checks did not succeed for this commit. Fix the failures before releasing.",
      acknowledgmentRequired: false,
    };
  }

  const hasRunning =
    commitStatuses.some(({ state }) => state === "pending") ||
    checkRuns.some(({ status }) => RUNNING_STATUSES.has(status));

  if (hasRunning) {
    return {
      id: "ci-status",
      status: "fail",
      severity: "blocking",
      message:
        "CI is still running for this commit. Wait for every check to finish successfully before releasing.",
      acknowledgmentRequired: false,
    };
  }

  return {
    id: "ci-status",
    status: "pass",
    severity: "blocking",
    message: "All reported CI checks succeeded for this commit.",
    acknowledgmentRequired: false,
  };
}
