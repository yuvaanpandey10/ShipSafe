import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GitHubApiError, createGitHubClient, invalidateGitHubReadCache } from "./github-client.js";

const TOKEN = "gho_test_token_value";

interface Call {
  readonly url: string;
  readonly headers: Headers;
}

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function clientWith(respond: () => Response) {
  const calls: Call[] = [];
  const fetchStub: typeof fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, headers: new Headers(init?.headers) });
    return Promise.resolve().then(respond);
  };
  return { client: createGitHubClient({ accessToken: TOKEN, fetch: fetchStub }), calls };
}

async function failureOf(promise: Promise<unknown>): Promise<GitHubApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof GitHubApiError) {
      return error;
    }
    throw error;
  }
  throw new Error("Expected a GitHubApiError");
}

const user = {
  id: 583231,
  login: "octocat",
  avatar_url: "https://avatars.githubusercontent.com/u/583231?v=4",
  site_admin: false,
};

describe("createGitHubClient.getAuthenticatedUser", () => {
  it("returns the user and sends the token to GitHub", async () => {
    const { client, calls } = clientWith(() => jsonResponse(200, user));

    const result = await client.getAuthenticatedUser();

    expect(result).toEqual({
      githubId: 583231n,
      username: "octocat",
      avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.github.com/user");
    expect(calls[0]?.headers.get("authorization")).toContain(TOKEN);
  });

  it.each([
    [401, {}, "token_revoked"],
    [429, {}, "rate_limited"],
    [403, { "x-ratelimit-remaining": "0" }, "rate_limited"],
    [403, {}, "permission_denied"],
    [404, {}, "github_unavailable"],
    [500, {}, "github_unavailable"],
    [502, {}, "github_unavailable"],
  ])("maps HTTP %i %j to %s", async (status, headers, code) => {
    const { client } = clientWith(() =>
      jsonResponse(status, { message: "nope secret-detail" }, headers),
    );

    const failure = await failureOf(client.getAuthenticatedUser());

    expect(failure.code).toBe(code);
  });

  it("retries a transient GitHub 5xx response before succeeding", async () => {
    let attempts = 0;
    const { client, calls } = clientWith(() => {
      attempts += 1;
      return attempts === 1 ? jsonResponse(503, { message: "temporary" }) : jsonResponse(200, user);
    });

    const result = await client.getAuthenticatedUser();

    expect(result.username).toBe("octocat");
    expect(calls).toHaveLength(2);
  });

  it("survives repeated transient GitHub 502 responses before succeeding", async () => {
    let attempts = 0;
    const { client, calls } = clientWith(() => {
      attempts += 1;
      return attempts <= 3
        ? jsonResponse(502, { message: "temporary gateway failure" })
        : jsonResponse(200, user);
    });

    const result = await client.getAuthenticatedUser();

    expect(result.username).toBe("octocat");
    expect(calls).toHaveLength(4);
  });

  it("maps a network failure to github_unavailable", async () => {
    const { client } = clientWith(() => {
      throw new TypeError("socket hang up secret-detail");
    });

    const failure = await failureOf(client.getAuthenticatedUser());

    expect(failure.code).toBe("github_unavailable");
  });

  it("maps an unexpected response body to github_unavailable", async () => {
    const { client } = clientWith(() =>
      jsonResponse(200, { ...user, avatar_url: "http://insecure.example/a.png" }),
    );

    const failure = await failureOf(client.getAuthenticatedUser());

    expect(failure.code).toBe("github_unavailable");
  });

  it("never puts the token or GitHub's message in the error", async () => {
    const { client } = clientWith(() =>
      jsonResponse(401, { message: "Bad credentials secret-detail" }),
    );

    const failure = await failureOf(client.getAuthenticatedUser());

    expect(failure.message).toBe("GitHub API failed: token_revoked");
    expect(failure.message).not.toContain(TOKEN);
    expect(failure.message).not.toContain("secret-detail");
    expect(failure.name).toBe("GitHubApiError");
  });
});

function clientResponding(respond: (url: URL) => Response) {
  const calls: Call[] = [];
  const fetchStub: typeof fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, headers: new Headers(init?.headers) });
    return Promise.resolve().then(() => respond(new URL(url)));
  };
  return { client: createGitHubClient({ accessToken: TOKEN, fetch: fetchStub }), calls };
}

interface CapturedHttpCall {
  readonly method: string;
  readonly url: URL;
  readonly headers: Headers;
  readonly body: string;
}

function clientWithHttp(respond: (call: CapturedHttpCall) => Response) {
  const calls: CapturedHttpCall[] = [];
  const fetchStub: typeof fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const call: CapturedHttpCall = {
      method: request.method,
      url: new URL(request.url),
      headers: new Headers(request.headers),
      body: await request.clone().text(),
    };
    calls.push(call);
    return respond(call);
  };
  return { client: createGitHubClient({ accessToken: TOKEN, fetch: fetchStub }), calls };
}

function repo(id: number, fullName: string, permissions?: Record<string, boolean>) {
  return {
    id,
    full_name: fullName,
    default_branch: "main",
    ...(permissions === undefined ? {} : { permissions }),
  };
}

function nextLink(page: number): Record<string, string> {
  return {
    link: `<https://api.github.com/user/repos?per_page=100&sort=full_name&page=${page + 1}>; rel="next"`,
  };
}

describe("createGitHubClient.listRepositories", () => {
  beforeEach(() => {
    invalidateGitHubReadCache(TOKEN);
  });
  it("maps repositories and works out who can push", async () => {
    const { client } = clientResponding(() =>
      jsonResponse(200, [
        repo(1, "octocat/pushable", { push: true, pull: true }),
        repo(2, "octocat/admin", { admin: true }),
        repo(3, "octocat/maintain", { maintain: true }),
        repo(4, "someone/read-only", { pull: true }),
        repo(5, "someone/no-permissions"),
      ]),
    );

    const result = await client.listRepositories();

    expect(result).toEqual([
      { githubRepoId: 1n, fullName: "octocat/pushable", defaultBranch: "main", canPush: true },
      { githubRepoId: 2n, fullName: "octocat/admin", defaultBranch: "main", canPush: true },
      { githubRepoId: 3n, fullName: "octocat/maintain", defaultBranch: "main", canPush: true },
      { githubRepoId: 4n, fullName: "someone/read-only", defaultBranch: "main", canPush: false },
      {
        githubRepoId: 5n,
        fullName: "someone/no-permissions",
        defaultBranch: "main",
        canPush: false,
      },
    ]);
  });

  it("asks for 100 per page and sends the token", async () => {
    const { client, calls } = clientResponding(() => jsonResponse(200, []));

    const result = await client.listRepositories();

    expect(result).toEqual([]);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toContain("per_page=100");
    expect(calls[0]?.headers.get("authorization")).toContain(TOKEN);
  });

  it("follows the next link until the last page", async () => {
    const { client, calls } = clientResponding((url) => {
      const page = Number(url.searchParams.get("page") ?? "1");
      return page === 1
        ? jsonResponse(200, [repo(1, "octocat/a", { push: true })], nextLink(1))
        : jsonResponse(200, [repo(2, "octocat/b", { push: true })]);
    });

    const result = await client.listRepositories();

    expect(calls).toHaveLength(2);
    expect(result.map((r) => r.githubRepoId)).toEqual([1n, 2n]);
  });

  it("stops after 3 pages even when GitHub offers more", async () => {
    const { client, calls } = clientResponding((url) => {
      const page = Number(url.searchParams.get("page") ?? "1");
      return jsonResponse(200, [repo(page, `octocat/r${page}`, { push: true })], nextLink(page));
    });

    const result = await client.listRepositories();

    expect(calls).toHaveLength(3);
    expect(result.map((r) => r.githubRepoId)).toEqual([1n, 2n, 3n]);
  });

  it("maps an unexpected repository shape to github_unavailable", async () => {
    const { client } = clientResponding(() => jsonResponse(200, [{ id: 1, full_name: "a/b" }]));

    const failure = await failureOf(client.listRepositories());

    expect(failure.code).toBe("github_unavailable");
  });

  it("maps 401 to token_revoked without leaking GitHub's message", async () => {
    const { client } = clientResponding(() =>
      jsonResponse(401, { message: "Bad credentials secret-detail" }),
    );

    const failure = await failureOf(client.listRepositories());

    expect(failure.code).toBe("token_revoked");
    expect(failure.message).not.toContain("secret-detail");
    expect(failure.message).not.toContain(TOKEN);
  });
});

describe("GitHub release write operations", () => {
  it("creates an annotated tag ref and resolves it to the intended commit", async () => {
    const targetCommitSha = "a".repeat(40);
    const tagObjectSha = "b".repeat(40);
    let tagExists = false;
    const { client, calls } = clientWithHttp(({ method, url }) => {
      if (method === "GET" && url.pathname.endsWith("/git/ref/tags%2Fv1.2.3")) {
        return tagExists
          ? jsonResponse(200, {
              ref: "refs/tags/v1.2.3",
              object: { sha: tagObjectSha, type: "tag" },
            })
          : jsonResponse(404, { message: "Not Found" });
      }
      if (method === "POST" && url.pathname.endsWith("/git/tags")) {
        return jsonResponse(201, {
          sha: tagObjectSha,
          tag: "v1.2.3",
          message: "test annotated tag",
          object: { sha: targetCommitSha, type: "commit" },
        });
      }
      if (method === "POST" && url.pathname.endsWith("/git/refs")) {
        tagExists = true;
        return jsonResponse(201, {
          ref: "refs/tags/v1.2.3",
          object: { sha: tagObjectSha, type: "tag" },
        });
      }
      if (method === "GET" && url.pathname.endsWith(`/git/tags/${tagObjectSha}`)) {
        return jsonResponse(200, { object: { sha: targetCommitSha, type: "commit" } });
      }
      throw new Error(`Unexpected GitHub request: ${method} ${url.pathname}`);
    });

    await client.createAnnotatedTag(
      "octocat",
      "example",
      "v1.2.3",
      "test annotated tag",
      targetCommitSha,
    );

    const tagRequest = calls.find(
      (call) => call.method === "POST" && call.url.pathname.endsWith("/git/tags"),
    );
    const refRequest = calls.find(
      (call) => call.method === "POST" && call.url.pathname.endsWith("/git/refs"),
    );

    expect(JSON.parse(tagRequest?.body ?? "{}")).toMatchObject({
      tag: "v1.2.3",
      message: "test annotated tag",
      object: targetCommitSha,
      type: "commit",
    });
    expect(JSON.parse(refRequest?.body ?? "{}")).toMatchObject({
      ref: "refs/tags/v1.2.3",
      sha: tagObjectSha,
    });
    expect(await client.getTagCommit("octocat", "example", "v1.2.3")).toBe(targetCommitSha);
    expect(calls.every((call) => call.headers.get("authorization")?.includes(TOKEN))).toBe(true);
  });

  it("does not retarget a tag that already points to another commit", async () => {
    const existingCommitSha = "b".repeat(40);
    const { client, calls } = clientWithHttp(({ method, url }) => {
      if (method === "GET" && url.pathname.endsWith("/git/ref/tags%2Fv1.2.3")) {
        return jsonResponse(200, {
          ref: "refs/tags/v1.2.3",
          object: { sha: existingCommitSha, type: "commit" },
        });
      }
      throw new Error("A conflicting existing tag must not be modified.");
    });

    const failure = await failureOf(
      client.createAnnotatedTag("octocat", "example", "v1.2.3", "message", "a".repeat(40)),
    );

    expect(failure.code).toBe("github_unavailable");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe("GET");
  });

  it("creates and reads a published GitHub Release using the persisted tag and notes", async () => {
    const release = {
      id: 123,
      tag_name: "v1.2.3",
      name: "v1.2.3",
      body: "Release notes",
      draft: false,
      prerelease: false,
    };
    const { client, calls } = clientWithHttp(({ method, url }) => {
      if (method === "POST" && url.pathname.endsWith("/releases")) {
        return jsonResponse(201, release);
      }
      if (method === "GET" && url.pathname.endsWith("/releases/tags/v1.2.3")) {
        return jsonResponse(200, release);
      }
      throw new Error(`Unexpected GitHub request: ${method} ${url.pathname}`);
    });

    const created = await client.createRelease("octocat", "example", {
      tag: "v1.2.3",
      name: "v1.2.3",
      body: "Release notes",
    });
    const fetched = await client.getReleaseByTag("octocat", "example", "v1.2.3");

    expect(created).toEqual({
      id: 123,
      tagName: "v1.2.3",
      name: "v1.2.3",
      body: "Release notes",
      draft: false,
      prerelease: false,
    });
    expect(fetched).toEqual(created);
    expect(JSON.parse(calls[0]?.body ?? "{}")).toMatchObject({
      tag_name: "v1.2.3",
      name: "v1.2.3",
      body: "Release notes",
      draft: false,
      prerelease: false,
    });
    expect(calls[0]?.headers.get("authorization")).toContain(TOKEN);
  });
});

describe("GitHub rate-limit metadata", () => {
  it("exposes reset time and retry-after for HTTP 429", async () => {
    const resetSeconds = 1_800_000_000;
    const { client } = clientWith(() =>
      jsonResponse(
        429,
        { message: "Rate limit exceeded" },
        {
          "retry-after": "60",
          "x-ratelimit-reset": String(resetSeconds),
        },
      ),
    );

    const failure = await failureOf(client.getAuthenticatedUser());

    expect(failure.code).toBe("rate_limited");
    expect(failure.rateLimit).toEqual({
      resetAt: new Date(resetSeconds * 1000),
      retryAfterSeconds: 60,
    });
  });

  it("exposes reset time for a rate-limited HTTP 403", async () => {
    const resetSeconds = 1_800_000_000;
    const { client } = clientWith(() =>
      jsonResponse(
        403,
        { message: "API rate limit exceeded" },
        {
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": String(resetSeconds),
        },
      ),
    );

    const failure = await failureOf(client.getAuthenticatedUser());

    expect(failure.code).toBe("rate_limited");
    expect(failure.rateLimit).toEqual({
      resetAt: new Date(resetSeconds * 1000),
      retryAfterSeconds: null,
    });
  });

  it("keeps rate-limit metadata null when GitHub provides no timing headers", async () => {
    const { client } = clientWith(() => jsonResponse(429, {}));

    const failure = await failureOf(client.getAuthenticatedUser());

    expect(failure.code).toBe("rate_limited");
    expect(failure.rateLimit).toBeNull();
  });
});

describe("GitHub repository read cache integration", () => {
  it("reuses successful repository results across client instances", async () => {
    invalidateGitHubReadCache(TOKEN);

    const first = clientResponding(() =>
      jsonResponse(200, [repo(101, "octocat/cached", { push: true })]),
    );
    const second = clientResponding(() =>
      jsonResponse(200, [repo(102, "octocat/should-not-be-requested")]),
    );

    const firstResult = await first.client.listRepositories();
    const secondResult = await second.client.listRepositories();

    expect(first.calls).toHaveLength(1);
    expect(second.calls).toHaveLength(0);
    expect(secondResult).toEqual(firstResult);

    invalidateGitHubReadCache(TOKEN);
  });

  it("does not cache failed GitHub responses", async () => {
    invalidateGitHubReadCache(TOKEN);

    const failed = clientResponding(() => jsonResponse(500, { message: "temporary failure" }));
    const successful = clientResponding(() => jsonResponse(200, [repo(103, "octocat/recovered")]));

    await expect(failed.client.listRepositories()).rejects.toMatchObject({
      code: "github_unavailable",
    });

    const result = await successful.client.listRepositories();

    expect(failed.calls).toHaveLength(4);
    expect(successful.calls).toHaveLength(1);
    expect(result[0]?.fullName).toBe("octocat/recovered");

    invalidateGitHubReadCache(TOKEN);
  });

  it("does not cache rate-limit responses", async () => {
    invalidateGitHubReadCache(TOKEN);

    const limited = clientResponding(() => jsonResponse(429, { message: "Rate limit exceeded" }));
    const successful = clientResponding(() => jsonResponse(200, []));

    await expect(limited.client.listRepositories()).rejects.toMatchObject({
      code: "rate_limited",
    });

    await successful.client.listRepositories();

    expect(limited.calls).toHaveLength(1);
    expect(successful.calls).toHaveLength(1);

    invalidateGitHubReadCache(TOKEN);
  });

  it("fetches fresh repository data after explicit invalidation", async () => {
    invalidateGitHubReadCache(TOKEN);

    const first = clientResponding(() => jsonResponse(200, [repo(104, "octocat/old")]));
    const refreshed = clientResponding(() => jsonResponse(200, [repo(105, "octocat/new")]));

    await first.client.listRepositories();
    invalidateGitHubReadCache(TOKEN);

    const result = await refreshed.client.listRepositories();

    expect(first.calls).toHaveLength(1);
    expect(refreshed.calls).toHaveLength(1);
    expect(result[0]?.fullName).toBe("octocat/new");

    invalidateGitHubReadCache(TOKEN);
  });

  it("returns defensive copies so callers cannot mutate cached results", async () => {
    invalidateGitHubReadCache(TOKEN);

    const first = clientResponding(() => jsonResponse(200, [repo(106, "octocat/immutable")]));
    const second = clientResponding(() => jsonResponse(200, []));

    const initial = await first.client.listRepositories();
    const cached = await second.client.listRepositories();

    expect(second.calls).toHaveLength(0);
    expect(cached).not.toBe(initial);
    expect(cached[0]).not.toBe(initial[0]);
    expect(cached[0]?.fullName).toBe("octocat/immutable");

    invalidateGitHubReadCache(TOKEN);
  });
});

describe("createGitHubClient.getCommitHistory diagnostics", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("logs safe network diagnostics for an authenticated first-release history failure", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { client, calls } = clientWithHttp(() => {
      throw new TypeError("socket hang up private-detail");
    });

    await expect(
      client.getCommitHistory("octocat", "example", "main", null),
    ).rejects.toMatchObject({
      code: "github_unavailable",
    });

    expect(calls).toHaveLength(4);
    expect(log).toHaveBeenCalledWith("GitHub commit history request failed:", {
      operation: "list_commits",
      page: 1,
      failureKind: "network_or_timeout",
      upstreamStatus: null,
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("private-detail");
    expect(JSON.stringify(log.mock.calls)).not.toContain(TOKEN);
  });

  it("logs only safe field paths when GitHub returns an unexpected commit shape", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { client } = clientWithHttp(() =>
      jsonResponse(200, [
        {
          sha: "a".repeat(40),
          html_url: "https://github.com/octocat/example/commit/".concat(
            "a".repeat(40),
          ),
          commit: { message: "message", author: { name: 42, date: "2026-12-18T00:00:00Z" } },
        },
      ]),
    );

    await expect(client.getCommitHistory("octocat", "example", "main", null)).rejects.toMatchObject({
      code: "github_unavailable",
    });

    expect(log).toHaveBeenCalledWith("GitHub commit history response rejected:", {
      operation: "list_commits",
      page: 1,
      failureKind: "response_schema_mismatch",
      issuePaths: ["0.commit.author.name"],
    });
  });
});
