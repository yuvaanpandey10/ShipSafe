import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import type { AuthService } from "../services/auth-service.js";
import type { RepositoryService } from "../services/repository-service.js";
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

async function start(sessionService: SessionService): Promise<string> {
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
    webBaseUrl: "http://localhost:5173",
    secureCookies: false,
  });
  const server = await startServer(app);
  running.push(server);
  return server.baseUrl;
}

const signedIn = { cookie: `${SESSION_COOKIE}=good-token` };

function goodSessions(profile: AuthenticatedSession["user"] = user): SessionService {
  return sessionsWith((token) =>
    Promise.resolve(token === "good-token" ? sessionFor(profile) : null),
  );
}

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
