import type { Server } from "node:http";
import express, { type Express } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { errorHandler, notFoundHandler } from "./error-handlers.js";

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

function buildApp(): Express {
  const app = express();
  app.use(express.json({ limit: "20b" }));
  app.post("/echo", (req, res) => {
    res.json({ ok: true });
  });
  app.get("/boom", () => {
    throw new Error("kaboom secret-detail");
  });
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

const jsonHeaders = { "content-type": "application/json" };

describe("error handlers", () => {
  it("answers unknown routes with a JSON 404", async () => {
    const base = await start(buildApp());

    const res = await fetch(`${base}/nope`);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found", message: expect.any(String) } });
  });

  it("answers malformed JSON with 400 invalid_json", async () => {
    const base = await start(buildApp());

    const res = await fetch(`${base}/echo`, { method: "POST", headers: jsonHeaders, body: "{bad" });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "invalid_json", message: expect.any(String) },
    });
  });

  it("answers an oversized body with 413 payload_too_large", async () => {
    const base = await start(buildApp());

    const res = await fetch(`${base}/echo`, {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ padding: "x".repeat(100) }),
    });

    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({
      error: { code: "payload_too_large", message: expect.any(String) },
    });
  });

  it("hides unexpected errors and logs only the error class name", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const base = await start(buildApp());

    const res = await fetch(`${base}/boom`);
    const text = await res.text();

    expect(res.status).toBe(500);
    expect(JSON.parse(text)).toEqual({
      error: { code: "internal_error", message: expect.any(String) },
    });
    expect(text).not.toContain("secret-detail");
    expect(errorSpy).toHaveBeenCalledWith("Unhandled request error:", "Error");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("secret-detail");
  });
});
