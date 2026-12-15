import { beforeEach, describe, expect, it } from "vitest";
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
    [403, {}, "github_unavailable"],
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

    expect(failed.calls).toHaveLength(1);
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
