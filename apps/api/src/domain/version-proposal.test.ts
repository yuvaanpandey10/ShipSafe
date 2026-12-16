import { describe, expect, it } from "vitest";
import {
  compareStableVersions,
  proposeVersion,
  validateVersionOverride,
} from "./version-proposal.js";

describe("proposeVersion", () => {
  it("uses a major bump for breaking changes at 1.0.0+", () => {
    expect(
      proposeVersion({ latestVersion: "1.2.3", commits: [{ type: "fix", isBreaking: true }] }),
    ).toMatchObject({ version: "2.0.0", bump: "major" });
  });
  it("uses a minor bump for breaking changes before 1.0.0", () => {
    expect(
      proposeVersion({ latestVersion: "0.4.8", commits: [{ type: "feat", isBreaking: true }] })
        .version,
    ).toBe("0.5.0");
  });
  it("feature takes precedence over fixes", () => {
    expect(
      proposeVersion({
        latestVersion: "2.3.4",
        commits: [
          { type: "fix", isBreaking: false },
          { type: "feat", isBreaking: false },
        ],
      }).version,
    ).toBe("2.4.0");
  });
  it("fixes and other changes use a patch bump", () => {
    expect(
      proposeVersion({ latestVersion: "2.3.4", commits: [{ type: "docs", isBreaking: false }] })
        .version,
    ).toBe("2.3.5");
    expect(proposeVersion({ latestVersion: "2.3.4", commits: [] }).version).toBe("2.3.5");
  });
  it.each(["0.1.0", "1.0.0"] as const)("supports first release baseline %s", (baseline) => {
    expect(
      proposeVersion({ latestVersion: null, commits: [], firstReleaseBaseline: baseline }),
    ).toMatchObject({ version: baseline, tag: `v${baseline}`, bump: "first_release" });
  });
  it("defaults first release to 0.1.0", () => {
    expect(proposeVersion({ latestVersion: null, commits: [] }).version).toBe("0.1.0");
  });
  it("formats tags with a v prefix and explains the selected bump", () => {
    const result = proposeVersion({
      latestVersion: "1.2.3",
      commits: [{ type: "feat", isBreaking: false }],
    });
    expect(result.tag).toBe("v1.3.0");
    expect(result.reason).toContain("Feature");
  });
  it("rejects invalid latest versions", () => {
    expect(() => proposeVersion({ latestVersion: "v1.2.3", commits: [] })).toThrow();
  });
});

describe("validateVersionOverride", () => {
  it.each(["1", "1.2", "01.2.3", "1.02.3", "v1.2.3", "1.2.3-beta.1", ""])(
    "rejects invalid version %j",
    (value) => {
      expect(validateVersionOverride(value, "1.2.3")).not.toBeNull();
    },
  );
  it("rejects equal or lower versions", () => {
    expect(validateVersionOverride("1.2.3", "1.2.3")).not.toBeNull();
    expect(validateVersionOverride("1.2.2", "1.2.3")).not.toBeNull();
  });
  it("accepts a greater version", () => {
    expect(validateVersionOverride("1.2.4", "1.2.3")).toBeNull();
  });
  it("compares numeric boundaries without number precision loss", () => {
    expect(compareStableVersions("1.10.0", "1.9.99")).toBe(1);
    expect(compareStableVersions("9007199254740993.0.0", "9007199254740992.0.0")).toBe(1);
  });
});
