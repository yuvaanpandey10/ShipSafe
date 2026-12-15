import { describe, expect, it } from "vitest";
import { evaluateReleaseBranch } from "./release-branch-check.js";

describe("evaluateReleaseBranch", () => {
  it("passes when the release branch matches the default branch", () => {
    expect(
      evaluateReleaseBranch({
        releaseBranch: "main",
        defaultBranch: "main",
      }),
    ).toEqual({
      id: "release-branch",
      status: "pass",
      severity: "blocking",
      message: "The release targets the repository's default branch.",
      acknowledgmentRequired: false,
    });
  });

  it("blocks when the release branch differs from the default branch", () => {
    expect(
      evaluateReleaseBranch({
        releaseBranch: "develop",
        defaultBranch: "main",
      }),
    ).toMatchObject({
      status: "fail",
      severity: "blocking",
      acknowledgmentRequired: false,
    });
  });

  it.each([
    { releaseBranch: null, defaultBranch: "main" },
    { releaseBranch: "main", defaultBranch: null },
    { releaseBranch: "", defaultBranch: "main" },
    { releaseBranch: "main", defaultBranch: "" },
    { releaseBranch: "   ", defaultBranch: "main" },
    { releaseBranch: "main", defaultBranch: "   " },
    { releaseBranch: null, defaultBranch: null },
  ])("blocks when branch context is incomplete: %o", (snapshot) => {
    expect(evaluateReleaseBranch(snapshot)).toMatchObject({
      status: "fail",
      severity: "blocking",
      acknowledgmentRequired: false,
    });
  });
});
