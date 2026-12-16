import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import type { AuthService } from "../services/auth-service.js";
import {
  GitHubApiError,
  RepositoryServiceError,
  type RepositoryListItem,
  type RepositoryService,
} from "../services/repository-service.js";
import type { SessionService } from "../services/session-service.js";
import { startServer, type RunningServer } from "../test-support/start-server.js";
import { SESSION_COOKIE } from "./cookies.js";

const running: RunningServer[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(running.splice(0).map((server) => server.close()));
});

const user = {
  id: "user-1",
  githubId: 583231n,
  username: "octocat",
  avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
};

const sessions: SessionService = {
  create: () => Promise.reject(new Error("not used")),
  validate: (token) =>
    Promise.resolve(
      token === "good-token" ? { expiresAt: new Date("2030-01-01T00:00:00Z"), user } : null,
    ),
  destroy: () => Promise.resolve(),
  purgeExpired: () => Promise.resolve(0),
};

const authService: AuthService = {
  startLogin: () => {
    throw new Error("not used");
  },
  completeLogin: () => Promise.reject(new Error("not used")),
};

const item: RepositoryListItem = {
  githubRepoId: 1296269n,
  fullName: "octocat/hello-world",
  defaultBranch: "main",
  selected: false,
};
const wireItem = {
  githubRepoId: "1296269",
  fullName: "octocat/hello-world",
  defaultBranch: "main",
  selected: false,
};

const signedIn = { cookie: `${SESSION_COOKIE}=good-token`, origin: "http://localhost:5173" };

interface Behavior {
  readonly list?: () => Promise<RepositoryListItem[]>;
  readonly select?: () => Promise<RepositoryListItem>;
}

interface Calls {
  readonly list: { userId: string; query: string | undefined }[];
  readonly select: bigint[];
}

async function start(behavior: Behavior = {}): Promise<{ base: string; calls: Calls }> {
  const calls: Calls = { list: [], select: [] };
  const repositoryService: RepositoryService = {
    list: (profile, query) => {
      calls.list.push({ userId: profile.id, query });
      return (behavior.list ?? (() => Promise.resolve([item])))();
    },
    select: (_profile, githubRepoId) => {
      calls.select.push(githubRepoId);
      return (behavior.select ?? (() => Promise.resolve({ ...item, selected: true })))();
    },
  };
  const app = createApp({
    authService,
    sessionService: sessions,
    repositoryService,
    webBaseUrl: "http://localhost:5173",
    secureCookies: false,
  });
  const server = await startServer(app);
  running.push(server);
  return { base: server.baseUrl, calls };
}

function postSelect(
  base: string,
  body: string,
  contentType = "application/json",
): Promise<Response> {
  return fetch(`${base}/api/repositories/select`, {
    method: "POST",
    headers: { ...signedIn, "content-type": contentType },
    body,
  });
}

describe("GET /api/repositories", () => {
  it("returns 401 without a session and does not call the service", async () => {
    const { base, calls } = await start();

    const res = await fetch(`${base}/api/repositories`);

    expect(res.status).toBe(401);
    expect(calls.list).toHaveLength(0);
  });

  it("lists repositories with githubRepoId as a string", async () => {
    const { base } = await start();

    const res = await fetch(`${base}/api/repositories`, { headers: signedIn });

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ repositories: [wireItem] });
  });

  it("passes the query through, and undefined when there is none", async () => {
    const { base, calls } = await start();

    await fetch(`${base}/api/repositories?query=hello`, { headers: signedIn });
    await fetch(`${base}/api/repositories`, { headers: signedIn });

    expect(calls.list).toEqual([
      { userId: "user-1", query: "hello" },
      { userId: "user-1", query: undefined },
    ]);
  });

  it("returns the selected flag from the service", async () => {
    const { base } = await start({ list: () => Promise.resolve([{ ...item, selected: true }]) });

    const res = await fetch(`${base}/api/repositories`, { headers: signedIn });

    expect(await res.json()).toEqual({ repositories: [{ ...wireItem, selected: true }] });
  });

  it("returns an empty list when nothing matches", async () => {
    const { base } = await start({ list: () => Promise.resolve([]) });

    const res = await fetch(`${base}/api/repositories?query=zzz`, { headers: signedIn });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ repositories: [] });
  });

  it("rejects a repeated or too long query with 400", async () => {
    const { base, calls } = await start();

    const repeated = await fetch(`${base}/api/repositories?query=a&query=b`, { headers: signedIn });
    const tooLong = await fetch(`${base}/api/repositories?query=${"a".repeat(101)}`, {
      headers: signedIn,
    });

    expect(repeated.status).toBe(400);
    expect(tooLong.status).toBe(400);
    expect(await tooLong.json()).toEqual({
      error: { code: "invalid_query", message: expect.any(String) },
    });
    expect(calls.list).toHaveLength(0);
  });

  it("never returns fields other than the four public ones", async () => {
    const leaky = { ...item, accessToken: "ghp_secret-token" } as RepositoryListItem;
    const { base } = await start({ list: () => Promise.resolve([leaky]) });

    const res = await fetch(`${base}/api/repositories`, { headers: signedIn });
    const text = await res.text();

    expect(res.status).toBe(200);
    expect(text).not.toContain("secret-token");
    expect(text).not.toContain("accessToken");
  });

  it("answers 401 sign_in_required when the stored token is unusable", async () => {
    const { base } = await start({
      list: () => Promise.reject(new RepositoryServiceError("sign_in_required")),
    });

    const res = await fetch(`${base}/api/repositories`, { headers: signedIn });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: { code: "sign_in_required", message: expect.any(String) },
    });
  });

  const githubFailures = [
    { code: "token_revoked", status: 401, apiCode: "token_revoked" },
    { code: "rate_limited", status: 502, apiCode: "github_rate_limited" },
    { code: "github_unavailable", status: 502, apiCode: "github_unavailable" },
  ] as const;

  for (const failure of githubFailures) {
    it(`maps GitHub ${failure.code} to ${String(failure.status)} ${failure.apiCode}`, async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const { base } = await start({
        list: () => Promise.reject(new GitHubApiError(failure.code)),
      });

      const res = await fetch(`${base}/api/repositories`, { headers: signedIn });

      expect(res.status).toBe(failure.status);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toEqual({
        error: { code: failure.apiCode, message: expect.any(String) },
      });
    });
  }

  it("logs only the error class name for a GitHub failure", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { base } = await start({
      list: () => Promise.reject(new GitHubApiError("rate_limited")),
    });

    await fetch(`${base}/api/repositories`, { headers: signedIn });

    expect(errorSpy).toHaveBeenCalledWith("GitHub request failed:", "GitHubApiError");
  });

  it("answers an unexpected error with a generic 500 and no details", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { base } = await start({
      list: () => Promise.reject(new Error("database password hunter2")),
    });

    const res = await fetch(`${base}/api/repositories`, { headers: signedIn });
    const text = await res.text();

    expect(res.status).toBe(500);
    expect(text).toContain("internal_error");
    expect(text).not.toContain("hunter2");
  });
});

describe("POST /api/repositories/select", () => {
  it("returns 401 without a session and does not call the service", async () => {
    const { base, calls } = await start();

    const res = await fetch(`${base}/api/repositories/select`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ githubRepoId: "1296269" }),
    });

    expect(res.status).toBe(401);
    expect(calls.select).toHaveLength(0);
  });

  it("selects a repository and returns the item", async () => {
    const { base, calls } = await start();

    const res = await postSelect(base, JSON.stringify({ githubRepoId: "1296269" }));

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ...wireItem, selected: true });
    expect(calls.select).toEqual([1296269n]);
  });

  const badBodies = [
    ["empty object", "{}"],
    ["number id", JSON.stringify({ githubRepoId: 1296269 })],
    ["non-digit id", JSON.stringify({ githubRepoId: "abc" })],
    ["decimal id", JSON.stringify({ githubRepoId: "12.5" })],
    ["too many digits", JSON.stringify({ githubRepoId: "1".repeat(20) })],
  ] as const;

  for (const [label, body] of badBodies) {
    it(`rejects ${label} with 400`, async () => {
      const { base, calls } = await start();

      const res = await postSelect(base, body);

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "invalid_body", message: expect.any(String) },
      });
      expect(calls.select).toHaveLength(0);
    });
  }

  it("rejects a form-encoded body, so a cross-site form post cannot select", async () => {
    const { base, calls } = await start();

    const res = await postSelect(base, "githubRepoId=1296269", "application/x-www-form-urlencoded");

    expect(res.status).toBe(400);
    expect(calls.select).toHaveLength(0);
  });

  it("answers 404 repository_not_found", async () => {
    const { base } = await start({
      select: () => Promise.reject(new RepositoryServiceError("repository_not_found")),
    });

    const res = await postSelect(base, JSON.stringify({ githubRepoId: "1296269" }));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: "repository_not_found", message: expect.any(String) },
    });
  });

  it("maps a revoked token to 401 token_revoked", async () => {
    const { base } = await start({
      select: () => Promise.reject(new GitHubApiError("token_revoked")),
    });

    const res = await postSelect(base, JSON.stringify({ githubRepoId: "1296269" }));

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: { code: "token_revoked", message: expect.any(String) },
    });
  });

  it("does not exist as a GET", async () => {
    const { base, calls } = await start();

    const res = await fetch(`${base}/api/repositories/select?githubRepoId=1296269`, {
      headers: signedIn,
    });

    expect(res.status).toBe(404);
    expect(calls.select).toHaveLength(0);
  });
});
