import { describe, expect, it } from "vitest";
import { evaluateLatestReleaseCommit } from "./latest-release-commit-check.js";

describe("evaluateLatestReleaseCommit", () => {
  it("passes when the release commit matches the default branch HEAD", () => {
    expect(
      evaluateLatestReleaseCommit({
        releaseCommitSha: "abc123",
        defaultBranchHeadSha: "abc123",
      }),
    ).toEqual({
      id: "latest-release-commit",
      status: "pass",
      severity: "blocking",
      message: "The release targets the latest commit on the default branch.",
      acknowledgmentRequired: false,
    });
  });

  it("blocks when the release commit differs from the default branch HEAD", () => {
    expect(
      evaluateLatestReleaseCommit({
        releaseCommitSha: "abc123",
        defaultBranchHeadSha: "def456",
      }),
    ).toMatchObject({
      status: "fail",
      severity: "blocking",
      acknowledgmentRequired: false,
    });
  });

  it.each([
    { releaseCommitSha: null, defaultBranchHeadSha: "abc123" },
    { releaseCommitSha: "abc123", defaultBranchHeadSha: null },
    { releaseCommitSha: "", defaultBranchHeadSha: "abc123" },
    { releaseCommitSha: "abc123", defaultBranchHeadSha: "" },
    { releaseCommitSha: "   ", defaultBranchHeadSha: "abc123" },
    { releaseCommitSha: "abc123", defaultBranchHeadSha: "   " },
    { releaseCommitSha: null, defaultBranchHeadSha: null },
  ])("blocks when commit context is incomplete: %o", (snapshot) => {
    expect(evaluateLatestReleaseCommit(snapshot)).toMatchObject({
      status: "fail",
      severity: "blocking",
      acknowledgmentRequired: false,
    });
  });
});
