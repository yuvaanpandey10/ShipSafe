import { describe, expect, it } from "vitest";
import { GitHubApiError, createGitHubClient } from "./github-client.js";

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
