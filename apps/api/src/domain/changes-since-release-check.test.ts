import { describe, expect, it } from "vitest";
import { evaluateChangesSinceRelease } from "./changes-since-release-check.js";

describe("evaluateChangesSinceRelease", () => {
  it("passes when at least one commit exists since the previous release", () => {
    expect(
      evaluateChangesSinceRelease({
        commitsSincePreviousRelease: 3,
      }),
    ).toEqual({
      id: "changes-since-release",
      status: "pass",
      severity: "blocking",
      message: "At least one commit exists since the previous release.",
      acknowledgmentRequired: false,
    });
  });

  it("passes when exactly one commit exists", () => {
    expect(
      evaluateChangesSinceRelease({
        commitsSincePreviousRelease: 1,
      }),
    ).toMatchObject({
      status: "pass",
      severity: "blocking",
    });
  });

  it("uses first-release wording when validating the initial commit history", () => {
    expect(
      evaluateChangesSinceRelease({
        commitsSincePreviousRelease: 1,
        firstRelease: true,
      }),
    ).toMatchObject({
      status: "pass",
      message: "At least one commit exists on the default branch for the first release.",
    });
  });

  it("blocks an empty first-release branch with a specific message", () => {
    expect(
      evaluateChangesSinceRelease({
        commitsSincePreviousRelease: 0,
        firstRelease: true,
      }),
    ).toMatchObject({
      status: "fail",
      severity: "blocking",
      message:
        "The default branch has no commits. Add at least one commit before the first release.",
    });
  });

  it("blocks when no commits exist since the previous release", () => {
    expect(
      evaluateChangesSinceRelease({
        commitsSincePreviousRelease: 0,
      }),
    ).toMatchObject({
      status: "fail",
      severity: "blocking",
      acknowledgmentRequired: false,
    });
  });

  it.each([
    null,
    undefined,
    -1,
    -10,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
  ])("blocks when the commit count is invalid: %s", (count) => {
    expect(
      evaluateChangesSinceRelease({
        commitsSincePreviousRelease: count,
      }),
    ).toMatchObject({
      status: "fail",
      severity: "blocking",
      acknowledgmentRequired: false,
    });
  });
});
