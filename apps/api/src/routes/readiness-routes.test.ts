import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { GitHubApiError } from "../integrations/github/github-client.js";
import type { AuthService } from "../services/auth-service.js";
import {
  ReadinessGitHubError,
  type ReadinessResult,
  type ReadinessService,
} from "../services/readiness-service.js";
import type { RepositoryService } from "../services/repository-service.js";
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

const repositoryService: RepositoryService = {
  list: () => Promise.resolve([]),
  select: () => Promise.reject(new Error("not used")),
};

const input = {
  releaseBranch: "main",
  releaseCommitSha: "a".repeat(40),
  proposedTag: "v1.2.3",
};

const result: ReadinessResult = {
  repository: {
    githubRepoId: 1296269n,
    fullName: "octocat/hello-world",
    defaultBranch: "main",
  },
  checks: [],
  summary: {
    canPublish: true,
    blockingFailures: [],
    acknowledgmentRequiredWarnings: [],
    requiresAcknowledgment: false,
  },
};

const wireResult = {
  repository: {
    githubRepoId: "1296269",
    fullName: "octocat/hello-world",
    defaultBranch: "main",
  },
  checks: [],
  summary: {
    canPublish: true,
    blockingFailures: [],
    acknowledgmentRequiredWarnings: [],
    requiresAcknowledgment: false,
  },
};

const signedIn = { cookie: `${SESSION_COOKIE}=good-token`, origin: "http://localhost:5173" };

async function start(recheck: () => Promise<ReadinessResult> = () => Promise.resolve(result)) {
  const calls = {
    get: vi.fn(() => Promise.resolve(result)),
    recheck: vi.fn(recheck),
  };

  const readinessService: ReadinessService = {
    get: calls.get,
    recheck: calls.recheck,
  };

  const app = createApp({
    authService,
    sessionService: sessions,
    repositoryService,
    readinessService,
    webBaseUrl: "http://localhost:5173",
    secureCookies: false,
  });

  const server = await startServer(app);
  running.push(server);

  return { base: server.baseUrl, calls };
}

function queryString(): string {
  return new URLSearchParams({
    githubRepoId: "1296269",
    ...input,
  }).toString();
}

describe("GET /api/readiness", () => {
  it("requires a signed-in session", async () => {
    const { base, calls } = await start();

    const response = await fetch(`${base}/api/readiness?${queryString()}`);

    expect(response.status).toBe(401);
    expect(calls.get).not.toHaveBeenCalled();
  });

  it("returns readiness and serializes the repository ID as a string", async () => {
    const { base, calls } = await start();

    const response = await fetch(`${base}/api/readiness?${queryString()}`, {
      headers: signedIn,
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(wireResult);
    expect(calls.get).toHaveBeenCalledWith(user, 1296269n, input);
    expect(calls.recheck).not.toHaveBeenCalled();
  });

  it("rejects an invalid repository ID", async () => {
    const { base, calls } = await start();

    const response = await fetch(
      `${base}/api/readiness?${new URLSearchParams({ ...input, githubRepoId: "abc" })}`,
      { headers: signedIn },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "invalid_query", message: expect.any(String) },
    });
    expect(calls.get).not.toHaveBeenCalled();
  });

  it("rejects a malformed commit SHA", async () => {
    const { base, calls } = await start();

    const response = await fetch(
      `${base}/api/readiness?${new URLSearchParams({
        githubRepoId: "1296269",
        ...input,
        releaseCommitSha: "not-a-sha",
      })}`,
      { headers: signedIn },
    );

    expect(response.status).toBe(400);
    expect(calls.get).not.toHaveBeenCalled();
  });
});

describe("POST /api/readiness/recheck", () => {
  it("requires a signed-in session", async () => {
    const { base, calls } = await start();

    const response = await fetch(`${base}/api/readiness/recheck`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ githubRepoId: "1296269", ...input }),
    });

    expect(response.status).toBe(401);
    expect(calls.recheck).not.toHaveBeenCalled();
  });

  it("rechecks readiness and returns the result", async () => {
    const { base, calls } = await start();

    const response = await fetch(`${base}/api/readiness/recheck`, {
      method: "POST",
      headers: { ...signedIn, "content-type": "application/json" },
      body: JSON.stringify({ githubRepoId: "1296269", ...input }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(wireResult);
    expect(calls.recheck).toHaveBeenCalledWith(user, 1296269n, input);
    expect(calls.get).not.toHaveBeenCalled();
  });

  it("returns a safe stage-specific error when a live GitHub check fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { base } = await start(() =>
      Promise.reject(new ReadinessGitHubError("commit_ci", new Error("private provider response"))),
    );

    const response = await fetch(`${base}/api/readiness/recheck`, {
      method: "POST",
      headers: { ...signedIn, "content-type": "application/json" },
      body: JSON.stringify({ githubRepoId: "1296269", ...input }),
    });

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: {
        code: "github_readiness_failed",
        message: expect.stringContaining("commit ci"),
      },
    });
    expect(log).toHaveBeenCalledWith("GitHub readiness request failed:", {
      operation: "commit_ci",
      upstreamCode: "unexpected_upstream_error",
    });
    expect(log.mock.calls.flat().join(" ")).not.toContain("private provider response");
  });

  it("explains when GitHub denies access to a readiness operation", async () => {
    const { base } = await start(() =>
      Promise.reject(
        new ReadinessGitHubError("commit_ci", new GitHubApiError("permission_denied")),
      ),
    );

    const response = await fetch(`${base}/api/readiness/recheck`, {
      method: "POST",
      headers: { ...signedIn, "content-type": "application/json" },
      body: JSON.stringify({ githubRepoId: "1296269", ...input }),
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: {
        code: "github_permission_denied",
        message: expect.stringContaining("GitHub denied access"),
      },
    });
  });

  it("rejects an invalid request body", async () => {
    const { base, calls } = await start();

    const response = await fetch(`${base}/api/readiness/recheck`, {
      method: "POST",
      headers: { ...signedIn, "content-type": "application/json" },
      body: JSON.stringify({ githubRepoId: "abc", ...input }),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "invalid_body", message: expect.any(String) },
    });
    expect(calls.recheck).not.toHaveBeenCalled();
  });

  it("does not accept a form-encoded request body", async () => {
    const { base, calls } = await start();

    const response = await fetch(`${base}/api/readiness/recheck`, {
      method: "POST",
      headers: { ...signedIn, "content-type": "application/x-www-form-urlencoded" },
      body: "githubRepoId=1296269",
    });

    expect(response.status).toBe(400);
    expect(calls.recheck).not.toHaveBeenCalled();
  });
});
