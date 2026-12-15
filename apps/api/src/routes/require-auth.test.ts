import type { Server } from "node:http";
import express, { type Express } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthenticatedSession, SessionService } from "../services/session-service.js";
import { SESSION_COOKIE } from "./cookies.js";
import { errorHandler, notFoundHandler } from "./error-handlers.js";
import { getAuth, requireAuth } from "./require-auth.js";

const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(closers.splice(0).map((close) => close()));
});

async function start(app: Express): Promise<string> {
  const server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => {
      resolve(listening);
    });
  });
  closers.push(
    () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      }),
  );
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Server has no address");
  }
  return `http://127.0.0.1:${address.port}`;
}

const session: AuthenticatedSession = {
  expiresAt: new Date("2030-01-01T00:00:00Z"),
  user: { username: "octocat" } as AuthenticatedSession["user"],
};

function sessionsWith(validate: SessionService["validate"]): SessionService {
  return {
    create: () => Promise.reject(new Error("not used")),
    validate,
    destroy: () => Promise.resolve(),
    purgeExpired: () => Promise.resolve(0),
  };
}

function buildApp(sessions: SessionService): Express {
  const app = express();
  app.get("/protected", requireAuth(sessions), (_req, res) => {
    res.json({ username: getAuth(res).user.username });
  });
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

describe("requireAuth", () => {
  it("returns 401 without a session cookie and does not hit the session service", async () => {
    const seen: string[] = [];
    const base = await start(
      buildApp(
        sessionsWith((token) => {
          seen.push(token);
          return Promise.resolve(session);
        }),
      ),
    );

    const res = await fetch(`${base}/protected`);

    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      error: { code: "unauthenticated", message: expect.any(String) },
    });
    expect(seen).toEqual([]);
  });

  it("returns 401 for an unknown or expired token", async () => {
    const seen: string[] = [];
    const base = await start(
      buildApp(
        sessionsWith((token) => {
          seen.push(token);
          return Promise.resolve(null);
        }),
      ),
    );

    const res = await fetch(`${base}/protected`, {
      headers: { cookie: `${SESSION_COOKIE}=abc` },
    });

    expect(res.status).toBe(401);
    expect(seen).toEqual(["abc"]);
  });

  it("lets a valid session through and exposes it to the handler", async () => {
    const base = await start(buildApp(sessionsWith(() => Promise.resolve(session))));

    const res = await fetch(`${base}/protected`, {
      headers: { cookie: `${SESSION_COOKIE}=good-token` },
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ username: "octocat" });
  });

  it("returns a generic 500 and logs no details when the session lookup fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const base = await start(
      buildApp(sessionsWith(() => Promise.reject(new Error("db down secret-detail")))),
    );

    const res = await fetch(`${base}/protected`, {
      headers: { cookie: `${SESSION_COOKIE}=good-token` },
    });
    const text = await res.text();

    expect(res.status).toBe(500);
    expect(JSON.parse(text)).toEqual({
      error: { code: "internal_error", message: expect.any(String) },
    });
    expect(text).not.toContain("secret-detail");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("secret-detail");
  });
});
