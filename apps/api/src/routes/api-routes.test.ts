import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import type { AuthService } from "../services/auth-service.js";
import type { RepositoryService } from "../services/repository-service.js";
import type { ReleaseRecord } from "../data/release-repository.js";
import { ReleaseServiceError, type ReleaseService } from "../services/release-service.js";
import type { PublishReleaseService } from "../services/publish-release-service.js";
import type { AuthenticatedSession, SessionService } from "../services/session-service.js";
import { startServer, type RunningServer } from "../test-support/start-server.js";
import { SESSION_COOKIE } from "./cookies.js";

const running: RunningServer[] = [];

const unusedRepositoryService: RepositoryService = {
  list: () => Promise.reject(new Error("not used")),
  select: () => Promise.reject(new Error("not used")),
};

afterEach(async () => {
  await Promise.all(running.splice(0).map((server) => server.close()));
});

const user = {
  id: "user-1",
  githubId: 583231n,
  username: "octocat",
  avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
};

function sessionFor(profile: AuthenticatedSession["user"]): AuthenticatedSession {
  return { expiresAt: new Date("2030-01-01T00:00:00Z"), user: profile };
}

function sessionsWith(validate: SessionService["validate"]): SessionService {
  return {
    create: () => Promise.reject(new Error("not used")),
    validate,
    destroy: () => Promise.resolve(),
    purgeExpired: () => Promise.resolve(0),
  };
}

async function start(
  sessionService: SessionService,
  releaseService?: ReleaseService,
  publishReleaseService?: PublishReleaseService,
): Promise<string> {
  const authService: AuthService = {
    startLogin: () => {
      throw new Error("not used");
    },
    completeLogin: () => Promise.reject(new Error("not used")),
  };
  const app = createApp({
    authService,
    sessionService,
    repositoryService: unusedRepositoryService,
    releaseService,
    publishReleaseService,
    webBaseUrl: "http://localhost:5173",
    secureCookies: false,
  });
  const server = await startServer(app);
  running.push(server);
  return server.baseUrl;
}

const signedIn = { cookie: `${SESSION_COOKIE}=good-token`, origin: "http://localhost:5173" };

function goodSessions(profile: AuthenticatedSession["user"] = user): SessionService {
  return sessionsWith((token) =>
    Promise.resolve(token === "good-token" ? sessionFor(profile) : null),
  );
}

describe("CSRF origin validation", () => {
  it("rejects an untrusted Origin before processing an authenticated API write", async () => {
    const base = await start(goodSessions());
    const res = await fetch(`${base}/api/changelog`, {
      method: "POST",
      headers: {
        cookie: `${SESSION_COOKIE}=good-token`,
        origin: "https://attacker.example",
        "content-type": "application/json",
      },
      body: JSON.stringify({ commits: [] }),
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: { code: "csrf_origin_rejected", message: expect.any(String) },
    });
  });

  it.each(["null", "not a url", "http://localhost:5173/"])(
    "rejects an invalid Origin value (%s)",
    async (origin) => {
      const base = await start(goodSessions());
      const res = await fetch(`${base}/api/changelog`, {
        method: "POST",
        headers: {
          cookie: `${SESSION_COOKIE}=good-token`,
          origin,
          "content-type": "application/json",
        },
        body: JSON.stringify({ commits: [] }),
      });
      expect(res.status).toBe(403);
    },
  );

  it("rejects missing Origin and Referer on an authenticated API write", async () => {
    const base = await start(goodSessions());
    const res = await fetch(`${base}/api/changelog`, {
      method: "POST",
      headers: {
        cookie: `${SESSION_COOKIE}=good-token`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ commits: [] }),
    });
    expect(res.status).toBe(403);
  });

  it("accepts a same-origin Referer when Origin is absent", async () => {
    const base = await start(goodSessions());
    const res = await fetch(`${base}/api/changelog`, {
      method: "POST",
      headers: {
        cookie: `${SESSION_COOKIE}=good-token`,
        referer: "http://localhost:5173/releases/new",
        "content-type": "application/json",
      },
      body: JSON.stringify({ commits: [] }),
    });
    expect(res.status).toBe(200);
  });
});

describe("POST /api/changelog", () => {
  it("generates a changelog from a large compact commit batch", async () => {
    const base = await start(goodSessions());
    const commits = Array.from({ length: 500 }, (_, index) => ({
      sha: index.toString(16).padStart(40, "0"),
      url: "",
      header: `feat: add capability ${index}`,
      type: "feat",
      description: `add capability ${index} ${"details ".repeat(20)}`,
      compliance: "conventional",
      isBreaking: false,
      breakingChangeDescriptions: [],
    }));

    const res = await fetch(`${base}/api/changelog`, {
      method: "POST",
      headers: { ...signedIn, "content-type": "application/json" },
      body: JSON.stringify({ commits }),
    });
    const body = (await res.json()) as { markdown?: string };

    expect(res.status).toBe(200);
    expect(body.markdown).toContain("## Features");
    expect(body.markdown).toContain("add capability 499");
    expect(body.markdown).not.toContain("No changes to include.");
  });
});

describe("GET /api/me", () => {
  it("returns 401 without a session cookie", async () => {
    const base = await start(goodSessions());

    const res = await fetch(`${base}/api/me`);

    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      error: { code: "unauthenticated", message: expect.any(String) },
    });
  });

  it("returns 401 for an unknown or expired token", async () => {
    const base = await start(goodSessions());

    const res = await fetch(`${base}/api/me`, {
      headers: { cookie: `${SESSION_COOKIE}=stale-token` },
    });

    expect(res.status).toBe(401);
  });

  it("returns the current user with githubId as a string", async () => {
    const base = await start(goodSessions());

    const res = await fetch(`${base}/api/me`, { headers: signedIn });
    const body: unknown = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(body).toEqual({
      id: "user-1",
      githubId: "583231",
      username: "octocat",
      avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
    });
  });

  it("never returns fields other than the four public ones", async () => {
    const leaky = { ...user, encryptedToken: "v1.secret-ciphertext", email: "a@example.com" };
    const base = await start(goodSessions(leaky));

    const res = await fetch(`${base}/api/me`, { headers: signedIn });
    const text = await res.text();

    expect(res.status).toBe(200);
    expect(Object.keys(JSON.parse(text) as object).sort()).toEqual([
      "avatarUrl",
      "githubId",
      "id",
      "username",
    ]);
    expect(text).not.toContain("secret-ciphertext");
    expect(text).not.toContain("a@example.com");
  });

  it("answers an unknown /api path with a JSON 404 for a signed-in user", async () => {
    const base = await start(goodSessions());

    const res = await fetch(`${base}/api/nope`, { headers: signedIn });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found", message: expect.any(String) } });
  });
});

function releaseRecord(overrides: Partial<ReleaseRecord> = {}): ReleaseRecord {
  return {
    id: "release-1",
    ownerUserId: "user-1",
    repositoryId: "repository-1",
    idempotencyKey: "request-1",
    status: "REVIEW",
    releaseBranch: "main",
    targetCommitSha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    version: "1.2.0",
    tag: "v1.2.0",
    changelog: "## Features`n- Add feature",
    readinessSnapshot: { summary: "ready" },
    confirmedAt: null,
    tagCreatedAt: null,
    publishedAt: null,
    failureStage: null,
    failureCode: null,
    createdAt: new Date("2026-12-16T00:00:00.000Z"),
    updatedAt: new Date("2026-12-16T00:00:00.000Z"),
    repository: { githubRepoId: 123n, fullName: "octocat/example" },
    ...overrides,
  } as ReleaseRecord;
}

function releaseServiceWith(overrides: Partial<ReleaseService> = {}): ReleaseService {
  const record = releaseRecord();
  return {
    createDraft: vi.fn(async () => record),
    get: vi.fn(async () => record),
    list: vi.fn(async () => ({ releases: [], hasMore: false, nextCursor: null })),
    transition: vi.fn(async () => record),
    deleteDraft: vi.fn(async () => undefined),
    deleteAllDrafts: vi.fn(async () => 0),
    archivePublished: vi.fn(async () => undefined),
    restorePublished: vi.fn(async () => undefined),
    deleteHistoryRecord: vi.fn(async () => undefined),
    clearEligibleHistory: vi.fn(async () => 0),
    ...overrides,
  };
}

describe("release API", () => {
  it("requires authentication before creating a release draft", async () => {
    const releaseService = releaseServiceWith();
    const base = await start(goodSessions(), releaseService);

    const res = await fetch(`${base}/api/releases`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        githubRepoId: "123",
        idempotencyKey: "request-1",
        releaseBranch: "main",
        targetCommitSha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        version: "1.2.0",
        tag: "v1.2.0",
        changelog: "Release notes",
        readinessSnapshot: { summary: "ready" },
      }),
    });

    expect(res.status).toBe(401);
    expect(releaseService.createDraft).not.toHaveBeenCalled();
  });

  it("creates a review draft with an owner-scoped user and BigInt repository ID", async () => {
    const record = releaseRecord();
    const createDraft = vi.fn(async () => record);
    const base = await start(goodSessions(), releaseServiceWith({ createDraft }));

    const res = await fetch(`${base}/api/releases`, {
      method: "POST",
      headers: { ...signedIn, "content-type": "application/json" },
      body: JSON.stringify({
        githubRepoId: "123",
        idempotencyKey: "request-1",
        releaseBranch: "main",
        targetCommitSha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        version: "1.2.0",
        tag: "v1.2.0",
        changelog: "Release notes",
        readinessSnapshot: { summary: "ready" },
      }),
    });

    expect(res.status).toBe(201);
    expect(createDraft).toHaveBeenCalledWith(
      expect.objectContaining({ id: "user-1" }),
      expect.objectContaining({ githubRepoId: 123n, idempotencyKey: "request-1" }),
    );
    expect(await res.json()).toMatchObject({
      id: "release-1",
      githubRepoId: "123",
      status: "REVIEW",
      tag: "v1.2.0",
    });
  });

  it("returns a safe, owner-scoped release history page", async () => {
    const record = releaseRecord({
      status: "PUBLISHED",
      publishedAt: new Date("2026-12-16T00:02:00.000Z"),
    });
    const list = vi.fn(async () => ({
      releases: [record],
      hasMore: true,
      nextCursor: record.id,
    }));
    const base = await start(goodSessions(), releaseServiceWith({ list }));

    const res = await fetch(`${base}/api/releases?githubRepoId=123&limit=10&includeArchived=true`, {
      headers: signedIn,
    });
    const body = (await res.json()) as {
      hasMore: boolean;
      nextCursor: string;
      releases: Array<Record<string, unknown>>;
    };

    expect(res.status).toBe(200);
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ id: "user-1" }), {
      githubRepoId: 123n,
      limit: 10,
      includeArchived: true,
    });
    expect(body).toMatchObject({
      hasMore: true,
      nextCursor: "release-1",
      releases: [
        {
          id: "release-1",
          repositoryName: "octocat/example",
          githubReleaseUrl: "https://github.com/octocat/example/releases/tag/v1.2.0",
          status: "PUBLISHED",
        },
      ],
    });
    expect(body.releases[0]).not.toHaveProperty("ownerUserId");
    expect(body.releases[0]).not.toHaveProperty("idempotencyKey");
  });

  it("deletes an owned review draft", async () => {
    const deleteHistoryRecord = vi.fn(async () => undefined);
    const base = await start(goodSessions(), releaseServiceWith({ deleteHistoryRecord }));

    const res = await fetch(`${base}/api/releases/release-1`, {
      method: "DELETE",
      headers: signedIn,
    });

    expect(res.status).toBe(204);
    expect(deleteHistoryRecord).toHaveBeenCalledOnce();
  });

  it("deletes a published ShipSafe history record without invoking GitHub publishing", async () => {
    const deleteHistoryRecord = vi.fn(async () => undefined);
    const base = await start(goodSessions(), releaseServiceWith({ deleteHistoryRecord }));
    const res = await fetch(`${base}/api/releases/release-1`, {
      method: "DELETE",
      headers: signedIn,
    });
    expect(res.status).toBe(204);
    expect(deleteHistoryRecord).toHaveBeenCalledWith(
      expect.objectContaining({ id: "user-1" }),
      "release-1",
    );
  });

  it.each(["archive", "restore"] as const)(
    "supports owner-scoped published history %s",
    async (action) => {
      const method = action === "archive" ? "archivePublished" : "restorePublished";
      const operation = vi.fn(async () => undefined);
      const base = await start(goodSessions(), releaseServiceWith({ [method]: operation }));
      const res = await fetch(`${base}/api/releases/release-1/${action}`, {
        method: "POST",
        headers: signedIn,
      });
      expect(res.status).toBe(204);
      expect(operation).toHaveBeenCalledWith(
        expect.objectContaining({ id: "user-1" }),
        "release-1",
      );
    },
  );

  it("clears only eligible history and returns the deleted count", async () => {
    const clearEligibleHistory = vi.fn(async () => 7);
    const base = await start(goodSessions(), releaseServiceWith({ clearEligibleHistory }));
    const res = await fetch(`${base}/api/releases/history`, {
      method: "DELETE",
      headers: signedIn,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deletedCount: 7 });
    expect(clearEligibleHistory).toHaveBeenCalledWith(expect.objectContaining({ id: "user-1" }));
  });
  it("deletes all owned review drafts and returns the deleted count", async () => {
    const deleteAllDrafts = vi.fn(async () => 3);
    const base = await start(goodSessions(), releaseServiceWith({ deleteAllDrafts }));

    const res = await fetch(`${base}/api/releases/drafts`, {
      method: "DELETE",
      headers: signedIn,
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deletedCount: 3 });
    expect(deleteAllDrafts).toHaveBeenCalledOnce();
  });

  it("rejects invalid release history filters before querying", async () => {
    const list = vi.fn();
    const base = await start(goodSessions(), releaseServiceWith({ list }));

    const res = await fetch(`${base}/api/releases?limit=1000&githubRepoId=not-an-id`, {
      headers: signedIn,
    });

    expect(res.status).toBe(400);
    expect(list).not.toHaveBeenCalled();
  });

  it("returns not found when the signed-in user does not own the release", async () => {
    const get = vi.fn(async () => {
      throw new ReleaseServiceError("release_not_found");
    });
    const base = await start(goodSessions(), releaseServiceWith({ get }));

    const res = await fetch(`${base}/api/releases/release-owned-by-someone-else`, {
      headers: signedIn,
    });

    expect(res.status).toBe(404);
    expect(get).toHaveBeenCalledWith(
      expect.objectContaining({ id: "user-1" }),
      "release-owned-by-someone-else",
    );
  });

  it("rejects invalid stable versions and tags that do not match the version", async () => {
    const createDraft = vi.fn();
    const base = await start(goodSessions(), releaseServiceWith({ createDraft }));
    const common = {
      githubRepoId: "123",
      idempotencyKey: "request-1",
      releaseBranch: "main",
      targetCommitSha: "abcdef1234567",
      changelog: "Release notes",
      readinessSnapshot: { summary: "ready" },
    };

    for (const invalid of [
      { version: "banana", tag: "latest" },
      { version: "1.2.3", tag: "v1.2.4" },
      { version: "01.2.3", tag: "v01.2.3" },
      { version: "1.2.3-beta.1", tag: "v1.2.3-beta.1" },
    ]) {
      const res = await fetch(`${base}/api/releases`, {
        method: "POST",
        headers: { ...signedIn, "content-type": "application/json" },
        body: JSON.stringify({ ...common, ...invalid }),
      });

      expect(res.status).toBe(400);
    }

    expect(createDraft).not.toHaveBeenCalled();
  });

  it("requires confirmation and accepts only warning acknowledgments for publishing", async () => {
    const publish = vi.fn(async () =>
      releaseRecord({
        status: "PUBLISHED",
        tagCreatedAt: new Date("2026-12-16T00:01:00.000Z"),
        publishedAt: new Date("2026-12-16T00:02:00.000Z"),
      }),
    );
    const publishReleaseService = { publish } as unknown as PublishReleaseService;
    const base = await start(goodSessions(), releaseServiceWith(), publishReleaseService);

    const invalid = await fetch(`${base}/api/releases/release-1/publish`, {
      method: "POST",
      headers: { ...signedIn, "content-type": "application/json" },
      body: JSON.stringify({
        confirmed: true,
        acknowledgedWarningIds: [],
        githubRepoId: "999",
        targetCommitSha: "f".repeat(40),
      }),
    });
    expect(invalid.status).toBe(400);
    expect(publish).not.toHaveBeenCalled();

    const res = await fetch(`${base}/api/releases/release-1/publish`, {
      method: "POST",
      headers: { ...signedIn, "content-type": "application/json" },
      body: JSON.stringify({
        confirmed: true,
        acknowledgedWarningIds: ["ci-warning"],
      }),
    });

    expect(res.status).toBe(200);
    expect(publish).toHaveBeenCalledWith(expect.objectContaining({ id: "user-1" }), "release-1", {
      confirmed: true,
      acknowledgedWarningIds: ["ci-warning"],
    });
    expect(await res.json()).toMatchObject({ status: "PUBLISHED", tag: "v1.2.0" });
  });

  it("requires authentication before guided publishing", async () => {
    const publish = vi.fn();
    const base = await start(goodSessions(), releaseServiceWith(), {
      publish,
    } as unknown as PublishReleaseService);

    const res = await fetch(`${base}/api/releases/release-1/publish`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirmed: true, acknowledgedWarningIds: [] }),
    });

    expect(res.status).toBe(401);
    expect(publish).not.toHaveBeenCalled();
  });

  it("does not expose a public release lifecycle transition endpoint", async () => {
    const transition = vi.fn();
    const base = await start(goodSessions(), releaseServiceWith({ transition }));

    const res = await fetch(`${base}/api/releases/release-1/transition`, {
      method: "POST",
      headers: { ...signedIn, "content-type": "application/json" },
      body: JSON.stringify({ nextStatus: "PUBLISHED" }),
    });

    expect(res.status).toBe(404);
    expect(transition).not.toHaveBeenCalled();
  });
});
