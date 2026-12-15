import type { ReadinessCheckResult } from "./readiness-check.js";

export interface ReleaseTagSnapshot {
  readonly proposedTag: string | null;
  /** null means the tag existence check could not be completed. */
  readonly tagExists: boolean | null;
}

/**
 * Ensures a proposed release tag does not already exist.
 * Missing or unknown tag context is blocking and can never pass.
 */
export function evaluateReleaseTag(snapshot: ReleaseTagSnapshot): ReadinessCheckResult {
  const { proposedTag, tagExists } = snapshot;

  if (!proposedTag?.trim() || tagExists === null) {
    return {
      id: "release-tag-conflict",
      status: "fail",
      severity: "blocking",
      message:
        "Release tag information is incomplete. Verify the proposed tag and check whether it already exists.",
      acknowledgmentRequired: false,
    };
  }

  if (tagExists) {
    return {
      id: "release-tag-conflict",
      status: "fail",
      severity: "blocking",
      message: "The proposed release tag already exists. Choose a new tag before releasing.",
      acknowledgmentRequired: false,
    };
  }

  return {
    id: "release-tag-conflict",
    status: "pass",
    severity: "blocking",
    message: "The proposed release tag is available.",
    acknowledgmentRequired: false,
  };
}
