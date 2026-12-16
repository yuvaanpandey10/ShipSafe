import { describe, expect, it } from "vitest";
import { buildChangelog, type ChangelogCommit } from "./changelog.js";

function commit(overrides: Partial<ChangelogCommit> = {}): ChangelogCommit {
  return {
    sha: "1234567890abcdef",
    url: "https://github.com/example/repo/commit/1234567890abcdef",
    header: "feat: add login",
    message: "feat: add login",
    type: "feat",
    description: "add login",
    compliance: "conventional",
    isBreaking: false,
    breakingChangeDescriptions: [],
    ...overrides,
  };
}

describe("buildChangelog", () => {
  it("groups sections in breaking, features, fixes, other order", () => {
    const result = buildChangelog([
      commit({ sha: "a", type: "chore", description: "update tooling" }),
      commit({ sha: "b", type: "fix", description: "fix crash" }),
      commit({ sha: "c", isBreaking: true, description: "change API" }),
      commit({ sha: "d", description: "add dashboard" }),
    ]);
    expect(result.indexOf("## Breaking Changes")).toBeLessThan(result.indexOf("## Features"));
    expect(result.indexOf("## Features")).toBeLessThan(result.indexOf("## Bug Fixes"));
    expect(result.indexOf("## Bug Fixes")).toBeLessThan(result.indexOf("## Other Changes"));
  });
  it("puts breaking commits first and does not duplicate them in their type section", () => {
    const result = buildChangelog([
      commit({ type: "feat", isBreaking: true, description: "replace API" }),
    ]);
    expect(result.match(/replace API/g)).toHaveLength(1);
    expect(result).not.toContain("## Features");
  });
  it("groups conventional feat and fix commits", () => {
    const result = buildChangelog([commit(), commit({ type: "fix", description: "repair login" })]);
    expect(result).toContain("## Features");
    expect(result).toContain("## Bug Fixes");
  });
  it("puts all other types and malformed messages under Other Changes", () => {
    const result = buildChangelog([
      commit({ type: "docs", description: "update guide" }),
      commit({
        type: null,
        compliance: "non_conventional",
        description: null,
        header: "misc cleanup",
      }),
    ]);
    expect(result).toContain("## Other Changes");
    expect(result).toContain("update guide");
    expect(result).toContain("misc cleanup");
  });
  it("includes stable short commit links when available", () => {
    expect(buildChangelog([commit()])).toContain(
      "[1234567](https://github.com/example/repo/commit/1234567890abcdef)",
    );
  });
  it("includes breaking footer details once when a header marker and footer coexist", () => {
    const result = buildChangelog([
      commit({ isBreaking: true, breakingChangeDescriptions: ["Old clients must migrate."] }),
    ]);
    expect(result.match(/Old clients must migrate/g)).toHaveLength(1);
  });
  it("normalizes multiline descriptions", () => {
    const result = buildChangelog([commit({ description: "add login\nwith safer\nvalidation" })]);
    expect(result).toContain("add login with safer validation");
  });
  it("returns a deterministic empty-history message", () => {
    expect(buildChangelog([])).toBe("## Changes\n\nNo changes to include.");
    expect(buildChangelog([commit({ description: "", header: "", message: "" })])).toBe(
      "## Changes\n\nNo changes to include.",
    );
  });
  it("omits entries with no meaningful text", () => {
    expect(buildChangelog([commit({ description: "", header: "", message: "" })])).not.toContain(
      "- ",
    );
  });
});
