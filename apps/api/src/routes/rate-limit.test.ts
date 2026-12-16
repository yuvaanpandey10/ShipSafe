import type { Server } from "node:http";
import express, { type Express } from "express";
import { afterEach, describe, expect, it } from "vitest";
import { createAuthRateLimiter, createAuthenticatedApiRateLimiter } from "./rate-limit.js";

const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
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

describe("createAuthRateLimiter", () => {
  it("allows requests up to the limit, then answers 429 with the JSON error shape", async () => {
    const app = express();
    app.use("/auth", createAuthRateLimiter({ windowMs: 60_000, limit: 2 }));
    app.get("/auth/ping", (_req, res) => {
      res.json({ ok: true });
    });
    const base = await start(app);

    const statuses: number[] = [];
    for (let i = 0; i < 2; i += 1) {
      statuses.push((await fetch(`${base}/auth/ping`)).status);
    }
    const blocked = await fetch(`${base}/auth/ping`);

    expect(statuses).toEqual([200, 200]);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("cache-control")).toBe("no-store");
    expect(await blocked.json()).toEqual({
      error: { code: "rate_limited", message: expect.any(String) },
    });
  });

  it("uses X-Forwarded-For for client identity when one proxy hop is trusted", async () => {
    const app = express();
    app.set("trust proxy", 1);
    app.use("/auth", createAuthRateLimiter({ windowMs: 60_000, limit: 1 }));
    app.get("/auth/ping", (_req, res) => {
      res.json({ ok: true });
    });
    const base = await start(app);

    const first = await fetch(`${base}/auth/ping`, {
      headers: { "X-Forwarded-For": "198.51.100.10" },
    });
    const blocked = await fetch(`${base}/auth/ping`, {
      headers: { "X-Forwarded-For": "198.51.100.10" },
    });
    const otherClient = await fetch(`${base}/auth/ping`, {
      headers: { "X-Forwarded-For": "198.51.100.11" },
    });

    expect(first.status).toBe(200);
    expect(blocked.status).toBe(429);
    expect(otherClient.status).toBe(200);
  });
});


describe("createAuthenticatedApiRateLimiter", () => {
  it("limits by validated user identity, isolates users, and leaves unmetered routes alone", async () => {
    const app = express();
    app.use((req, res, next) => {
      const userId = req.header("x-test-user");
      if (userId === undefined) {
        res.status(401).end();
        return;
      }
      res.locals.auth = { user: { id: userId } };
      next();
    });
    const limiter = createAuthenticatedApiRateLimiter({ windowMs: 60_000, limit: 2 });
    app.get("/api/expensive", limiter, (_req, res) => {
      res.json({ ok: true });
    });
    app.get("/api/light", (_req, res) => {
      res.json({ ok: true });
    });
    const base = await start(app);

    const unauthenticated = await fetch(`${base}/api/expensive`);
    expect(unauthenticated.status).toBe(401);

    const first = await fetch(`${base}/api/expensive`, {
      headers: { "x-test-user": "user-one" },
    });
    const second = await fetch(`${base}/api/expensive`, {
      headers: { "x-test-user": "user-one" },
    });
    const blocked = await fetch(`${base}/api/expensive`, {
      headers: { "x-test-user": "user-one" },
    });
    const otherUser = await fetch(`${base}/api/expensive`, {
      headers: { "x-test-user": "user-two" },
    });
    const light = await fetch(`${base}/api/light`, {
      headers: { "x-test-user": "user-one" },
    });

    expect([first.status, second.status]).toEqual([200, 200]);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("ratelimit")).not.toBeNull();
    expect(await blocked.json()).toEqual({
      error: { code: "rate_limited", message: expect.any(String) },
    });
    expect(otherUser.status).toBe(200);
    expect(light.status).toBe(200);
  });
});
