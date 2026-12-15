import { describe, expect, it } from "vitest";
import { evaluateReleaseTag } from "./release-tag-check.js";

describe("evaluateReleaseTag", () => {
  it("passes when the proposed tag is confirmed not to exist", () => {
    expect(
      evaluateReleaseTag({
        proposedTag: "v1.2.0",
        tagExists: false,
      }),
    ).toEqual({
      id: "release-tag-conflict",
      status: "pass",
      severity: "blocking",
      message: "The proposed release tag is available.",
      acknowledgmentRequired: false,
    });
  });

  it("blocks when the proposed tag already exists", () => {
    expect(
      evaluateReleaseTag({
        proposedTag: "v1.2.0",
        tagExists: true,
      }),
    ).toMatchObject({
      status: "fail",
      severity: "blocking",
      acknowledgmentRequired: false,
    });
  });

  it.each([
    { proposedTag: null, tagExists: false },
    { proposedTag: "", tagExists: false },
    { proposedTag: "   ", tagExists: false },
    { proposedTag: "v1.2.0", tagExists: null },
    { proposedTag: null, tagExists: null },
  ])("blocks when tag context is incomplete: %o", (snapshot) => {
    expect(evaluateReleaseTag(snapshot)).toMatchObject({
      status: "fail",
      severity: "blocking",
      acknowledgmentRequired: false,
    });
  });
});
