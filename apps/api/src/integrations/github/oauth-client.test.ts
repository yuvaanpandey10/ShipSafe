import { describe, expect, it, vi } from "vitest";
import { GitHubOAuthError, createGitHubOAuthClient } from "./oauth-client.js";

const CONFIG = {
  clientId: "test-client-id",
  clientSecret: "test-client-secret",
  callbackUrl: "http://localhost:3000/auth/github/callback",
};
const CODE = "one-time-code-123";
const TOKEN = "fake-access-token-abc";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function replying(body: unknown, status = 200): typeof fetch {
  return () => Promise.resolve(jsonResponse(body, status));
}

function clientWith(impl: typeof fetch) {
  const fetchMock = vi.fn<typeof fetch>(impl);
  return { fetchMock, client: createGitHubOAuthClient({ ...CONFIG, fetch: fetchMock }) };
}

function firstCall(fetchMock: { mock: { calls: Parameters<typeof fetch>[] } }) {
  const call = fetchMock.mock.calls[0];
  if (!call) {
    throw new Error("fetch was not called");
  }
  return { url: String(call[0]), init: call[1] ?? {} };
}

describe("buildAuthorizeUrl", () => {
  it("asks for public_repo with the callback and state, and never contains the secret", () => {
    const { client } = clientWith(replying({}));
    const url = new URL(client.buildAuthorizeUrl("state-xyz"));
    expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe(CONFIG.clientId);
    expect(url.searchParams.get("redirect_uri")).toBe(CONFIG.callbackUrl);
    expect(url.searchParams.get("scope")).toBe("public_repo");
    expect(url.searchParams.get("state")).toBe("state-xyz");
    expect(url.toString()).not.toContain(CONFIG.clientSecret);
  });
});

describe("exchangeCodeForToken", () => {
  it("posts the code and returns the access token", async () => {
    const { client, fetchMock } = clientWith(
      replying({ access_token: TOKEN, token_type: "bearer", scope: "public_repo" }),
    );
    await expect(client.exchangeCodeForToken(CODE)).resolves.toBe(TOKEN);
    const { url, init } = firstCall(fetchMock);
    expect(url).toBe("https://github.com/login/oauth/access_token");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("accept")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({
      client_id: CONFIG.clientId,
      client_secret: CONFIG.clientSecret,
      code: CODE,
      redirect_uri: CONFIG.callbackUrl,
    });
  });

  it("maps bad_verification_code (GitHub answers 200 with an error field)", async () => {
    const { client } = clientWith(replying({ error: "bad_verification_code" }));
    await expect(client.exchangeCodeForToken(CODE)).rejects.toMatchObject({
      code: "bad_verification_code",
    });
  });

  it("maps other GitHub errors and non-200 answers to token_exchange_failed", async () => {
    await expect(
      clientWith(replying({ error: "incorrect_client_credentials" })).client.exchangeCodeForToken(
        CODE,
      ),
    ).rejects.toMatchObject({ code: "token_exchange_failed" });
    await expect(
      clientWith(replying({}, 500)).client.exchangeCodeForToken(CODE),
    ).rejects.toMatchObject({ code: "token_exchange_failed" });
  });

  it("rejects a response without an access token", async () => {
    const { client } = clientWith(replying({ token_type: "bearer" }));
    await expect(client.exchangeCodeForToken(CODE)).rejects.toMatchObject({
      code: "unexpected_response",
    });
  });

  it("rejects a response that is not JSON", async () => {
    const { client } = clientWith(() => Promise.resolve(new Response("<html>", { status: 200 })));
    await expect(client.exchangeCodeForToken(CODE)).rejects.toMatchObject({
      code: "unexpected_response",
    });
  });

  it("turns network failures into network_error", async () => {
    const { client } = clientWith(() => Promise.reject(new Error("socket hang up")));
    await expect(client.exchangeCodeForToken(CODE)).rejects.toMatchObject({
      code: "network_error",
    });
  });

  it("never leaks the code, token or client secret in error messages", async () => {
    const { client } = clientWith(replying({ error: "bad_verification_code" }));
    try {
      await client.exchangeCodeForToken(CODE);
      expect.unreachable("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(GitHubOAuthError);
      const text = String(error);
      for (const secret of [CODE, TOKEN, CONFIG.clientSecret]) {
        expect(text).not.toContain(secret);
      }
    }
  });
});

describe("fetchAuthenticatedUser", () => {
  it("sends the token as a Bearer header and maps the profile", async () => {
    const { client, fetchMock } = clientWith(
      replying({ id: 12345, login: "octocat", avatar_url: "https://example.test/a.png", extra: 1 }),
    );
    await expect(client.fetchAuthenticatedUser(TOKEN)).resolves.toEqual({
      githubId: 12345n,
      username: "octocat",
      avatarUrl: "https://example.test/a.png",
    });
    const { url, init } = firstCall(fetchMock);
    expect(url).toBe("https://api.github.com/user");
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${TOKEN}`);
  });

  it("maps 401 to token_rejected (revoked token)", async () => {
    const { client } = clientWith(replying({ message: "Bad credentials" }, 401));
    await expect(client.fetchAuthenticatedUser(TOKEN)).rejects.toMatchObject({
      code: "token_rejected",
    });
  });

  it("maps other HTTP failures to user_fetch_failed", async () => {
    const { client } = clientWith(replying({ message: "boom" }, 503));
    await expect(client.fetchAuthenticatedUser(TOKEN)).rejects.toMatchObject({
      code: "user_fetch_failed",
    });
  });

  it("rejects a malformed profile", async () => {
    const { client } = clientWith(replying({ id: "not-a-number", login: "octocat" }));
    await expect(client.fetchAuthenticatedUser(TOKEN)).rejects.toMatchObject({
      code: "unexpected_response",
    });
  });

  it("turns network failures into network_error without leaking the token", async () => {
    const { client } = clientWith(() => Promise.reject(new Error("offline")));
    try {
      await client.fetchAuthenticatedUser(TOKEN);
      expect.unreachable("should have thrown");
    } catch (error) {
      expect(error).toMatchObject({ code: "network_error" });
      expect(String(error)).not.toContain(TOKEN);
    }
  });
});
