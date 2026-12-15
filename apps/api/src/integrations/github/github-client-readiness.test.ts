import { describe, expect, it } from "vitest";
import { GitHubApiError, createGitHubClient } from "./github-client.js";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function createClient(respond: (url: URL) => Response) {
  const calls: string[] = [];

  const fetchStub: typeof fetch = (input) => {
    const rawUrl =
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

    calls.push(rawUrl);
    return Promise.resolve(respond(new URL(rawUrl)));
  };

  return {
    client: createGitHubClient({
      accessToken: "gho_readiness_test_token",
      fetch: fetchStub,
    }),
    calls,
  };
}

async function expectGitHubError(
  promise: Promise<unknown>,
  code: GitHubApiError["code"],
): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    code,
    name: "GitHubApiError",
  });
}

describe("GitHub readiness read methods", () => {
  it("gets and validates the default branch HEAD SHA", async () => {
    const sha = "a".repeat(40);
    const { client, calls } = createClient((url) => {
      expect(url.pathname).toBe("/repos/octocat/hello-world/branches/main");

      return jsonResponse(200, {
        name: "main",
        commit: { sha },
      });
    });

    await expect(client.getBranchHead("octocat", "hello-world", "main")).resolves.toBe(sha);

    expect(calls).toHaveLength(1);
  });

  it("rejects incomplete branch responses", async () => {
    const { client } = createClient(() =>
      jsonResponse(200, {
        name: "main",
        commit: { sha: "not-a-valid-sha" },
      }),
    );

    await expectGitHubError(
      client.getBranchHead("octocat", "hello-world", "main"),
      "github_unavailable",
    );
  });

  it("reads check runs and commit statuses for the exact commit", async () => {
    const sha = "b".repeat(40);
    const { client, calls } = createClient((url) => {
      if (url.pathname.endsWith(`/commits/${sha}/check-runs`)) {
        return jsonResponse(200, {
          total_count: 1,
          check_runs: [
            {
              status: "completed",
              conclusion: "success",
            },
          ],
        });
      }

      if (url.pathname.endsWith(`/commits/${sha}/status`)) {
        return jsonResponse(200, {
          state: "success",
          total_count: 1,
          statuses: [{ state: "success" }],
        });
      }

      return jsonResponse(404, { message: "unexpected endpoint" });
    });

    await expect(client.getCommitCi("octocat", "hello-world", sha)).resolves.toEqual({
      checkRuns: [{ status: "completed", conclusion: "success" }],
      commitStatuses: [{ state: "success" }],
    });

    expect(calls).toHaveLength(2);
    expect(calls.every((call) => call.includes(sha))).toBe(true);
  });

  it("rejects malformed CI responses instead of returning incomplete data", async () => {
    const sha = "c".repeat(40);
    const { client } = createClient((url) => {
      if (url.pathname.endsWith(`/commits/${sha}/check-runs`)) {
        return jsonResponse(200, {
          check_runs: [{ status: "unknown", conclusion: null }],
        });
      }

      return jsonResponse(200, {
        state: "success",
        statuses: [],
      });
    });

    await expectGitHubError(
      client.getCommitCi("octocat", "hello-world", sha),
      "github_unavailable",
    );
  });

  it("returns the latest release tag", async () => {
    const { client, calls } = createClient((url) => {
      expect(url.pathname).toBe("/repos/octocat/hello-world/releases/latest");

      return jsonResponse(200, {
        tag_name: "v1.2.3",
      });
    });

    await expect(client.getLatestReleaseTag("octocat", "hello-world")).resolves.toBe("v1.2.3");

    expect(calls).toHaveLength(1);
  });

  it("returns null when the repository has no latest release", async () => {
    const { client } = createClient(() =>
      jsonResponse(404, {
        message: "Not Found",
      }),
    );

    await expect(client.getLatestReleaseTag("octocat", "hello-world")).resolves.toBeNull();
  });

  it("rejects an invalid latest release response", async () => {
    const { client } = createClient(() =>
      jsonResponse(200, {
        tag_name: "",
      }),
    );

    await expectGitHubError(
      client.getLatestReleaseTag("octocat", "hello-world"),
      "github_unavailable",
    );
  });

  it("confirms when a release tag exists", async () => {
    const { client, calls } = createClient((url) => {
      expect(decodeURIComponent(url.pathname)).toBe(
        "/repos/octocat/hello-world/git/ref/tags/v1.2.3",
      );

      return jsonResponse(200, {
        ref: "refs/tags/v1.2.3",
        object: {
          sha: "d".repeat(40),
          type: "tag",
          url: "https://api.github.com/repos/octocat/hello-world/git/tags/example",
        },
      });
    });

    await expect(client.releaseTagExists("octocat", "hello-world", "v1.2.3")).resolves.toBe(true);

    expect(calls).toHaveLength(1);
  });

  it("returns false when a release tag does not exist", async () => {
    const { client } = createClient(() =>
      jsonResponse(404, {
        message: "Not Found",
      }),
    );

    await expect(client.releaseTagExists("octocat", "hello-world", "v9.9.9")).resolves.toBe(false);
  });

  it("does not treat non-404 tag lookup failures as a missing tag", async () => {
    const { client } = createClient(() =>
      jsonResponse(500, {
        message: "Internal Server Error",
      }),
    );

    await expectGitHubError(
      client.releaseTagExists("octocat", "hello-world", "v1.2.3"),
      "github_unavailable",
    );
  });

  it("returns the commit count between two references", async () => {
    const { client, calls } = createClient((url) => {
      expect(url.pathname).toBe("/repos/octocat/hello-world/compare/v1.0.0...main");

      return jsonResponse(200, {
        status: "ahead",
        total_commits: 7,
        commits: [],
      });
    });

    await expect(
      client.compareCommitCount("octocat", "hello-world", "v1.0.0", "main"),
    ).resolves.toBe(7);

    expect(calls).toHaveLength(1);
  });

  it("rejects invalid commit comparison counts", async () => {
    const { client } = createClient(() =>
      jsonResponse(200, {
        status: "ahead",
        total_commits: -1,
        commits: [],
      }),
    );

    await expectGitHubError(
      client.compareCommitCount("octocat", "hello-world", "v1.0.0", "main"),
      "github_unavailable",
    );
  });

  it("maps revoked credentials safely for readiness reads", async () => {
    const { client } = createClient(() =>
      jsonResponse(401, {
        message: "Bad credentials secret-detail",
      }),
    );

    const error = await client
      .getLatestReleaseTag("octocat", "hello-world")
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(GitHubApiError);
    expect(error).toMatchObject({ code: "token_revoked" });
    expect((error as Error).message).not.toContain("secret-detail");
  });

  it("reads and chronologically sorts commits since a release tag", async () => {
    const { client } = createClient((url) => {
      expect(url.pathname).toBe("/repos/octocat/hello-world/compare/v1.0.0...main");
      return jsonResponse(200, {
        total_commits: 2,
        commits: [
          {
            sha: "b".repeat(40),
            html_url: "https://github.com/octocat/hello-world/commit/" + "b".repeat(40),
            commit: {
              message: "fix: second",
              author: { name: "Octo", date: "2026-01-02T00:00:00Z" },
            },
          },
          {
            sha: "a".repeat(40),
            html_url: "https://github.com/octocat/hello-world/commit/" + "a".repeat(40),
            commit: {
              message: "feat: first",
              author: { name: "Octo", date: "2026-01-01T00:00:00Z" },
            },
          },
        ],
      });
    });
    const result = await client.getCommitHistory("octocat", "hello-world", "main", "v1.0.0");
    expect(result.commits.map((item) => item.message)).toEqual(["feat: first", "fix: second"]);
    expect(result.totalCommits).toBe(2);
    expect(result.truncated).toBe(false);
  });
});
