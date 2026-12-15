import { describe, expect, it } from "vitest";
import { filterRepositories } from "./repository-filter.js";

const repos = [
  { fullName: "octocat/Hello-World", canPush: true },
  { fullName: "octocat/spoon-knife", canPush: true },
  { fullName: "someone/hello-docs", canPush: true },
  { fullName: "someone/read-only-hello", canPush: false },
];

describe("filterRepositories", () => {
  it("keeps only repositories the user can push to", () => {
    expect(filterRepositories(repos, undefined).map((r) => r.fullName)).toEqual([
      "octocat/Hello-World",
      "octocat/spoon-knife",
      "someone/hello-docs",
    ]);
  });

  it("treats an empty or blank query as no query", () => {
    expect(filterRepositories(repos, "")).toHaveLength(3);
    expect(filterRepositories(repos, "   ")).toHaveLength(3);
  });

  it("matches case-insensitively and trims the query", () => {
    expect(filterRepositories(repos, "  HELLO ").map((r) => r.fullName)).toEqual([
      "octocat/Hello-World",
      "someone/hello-docs",
    ]);
  });

  it("matches the owner part of the full name", () => {
    expect(filterRepositories(repos, "someone/")).toHaveLength(1);
  });

  it("never returns a read-only repository, even when it matches", () => {
    expect(filterRepositories(repos, "read-only")).toEqual([]);
  });

  it("returns an empty list when nothing matches and does not change the input", () => {
    const copy = [...repos];

    expect(filterRepositories(repos, "zzz")).toEqual([]);
    expect(repos).toEqual(copy);
  });
});
