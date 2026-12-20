import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createApp, type AppDeps } from "./app.js";
import { startServer, type RunningServer } from "./test-support/start-server.js";

function serviceStub<T>(): T {
  return new Proxy(
    {},
    {
      get: () => async () => ({}),
    },
  ) as unknown as T;
}

const servers: RunningServer[] = [];
const directories: string[] = [];

async function startWithWebBuild(databaseReadinessCheck?: () => Promise<void>): Promise<string> {
  const webDistPath = await mkdtemp(join(tmpdir(), "shipsafe-web-"));
  directories.push(webDistPath);
  await mkdir(join(webDistPath, "assets"));
  await mkdir(join(webDistPath, "server"));
  await writeFile(
    join(webDistPath, "server", "entry-server.js"),
    "export function render(url) { return { html: ``, initialData: { user: null, pathname: new URL(url, `http://shipsafe.internal`).pathname, error: null } }; }",
  );
  await writeFile(join(webDistPath, "index.html"), "<!doctype html><title>ShipSafe demo</title>");
  await writeFile(join(webDistPath, "assets", "app.js"), "console.log('ShipSafe');");

  const deps: AppDeps = {
    authService: serviceStub<AppDeps["authService"]>(),
    sessionService: serviceStub<AppDeps["sessionService"]>(),
    repositoryService: serviceStub<AppDeps["repositoryService"]>(),
    webBaseUrl: "http://localhost:5173",
    secureCookies: false,
    webDistPath,
    databaseReadinessCheck,
  };
  const server = await startServer(createApp(deps));
  servers.push(server);
  return server.baseUrl;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

describe("same-origin web build", () => {
  it("returns ready when the database check succeeds", async () => {
    const baseUrl = await startWithWebBuild(async () => {});
    const response = await fetch(`${baseUrl}/ready`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ready" });
  });

  it("returns not ready when the database check fails", async () => {
    const baseUrl = await startWithWebBuild(async () => {
      throw new Error("database unavailable");
    });
    const response = await fetch(`${baseUrl}/ready`);

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      status: "not_ready",
      reason: "database_unavailable",
    });
  });

  it("reports readiness only when the database check is configured", async () => {
    const baseUrl = await startWithWebBuild();
    const response = await fetch(`${baseUrl}/ready`);

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      status: "not_ready",
      reason: "database_check_unconfigured",
    });
  });

  it("serves the built index document at the root", async () => {
    const baseUrl = await startWithWebBuild();
    const response = await fetch(baseUrl, { headers: { accept: "text/html" } });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(await response.text()).toContain("ShipSafe demo");
  });

  it("allows trusted GitHub avatar images in the content security policy", async () => {
    const baseUrl = await startWithWebBuild();
    const response = await fetch(baseUrl, { headers: { accept: "text/html" } });
    const policy = response.headers.get("content-security-policy");

    expect(policy).toContain("img-src");
    expect(policy).toContain("https://avatars.githubusercontent.com");
  });

  it("serves existing static assets without using the SPA fallback", async () => {
    const baseUrl = await startWithWebBuild();
    const response = await fetch(`${baseUrl}/assets/app.js`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("javascript");
    expect(await response.text()).toContain("console.log");
  });

  it.each([
    "/",
    "/home",
    "/contact",
    "/repositories",
    "/release",
    "/history",
    "/manage-history",
    "/drafts",
    "/archived",
    "/releases/release_123",
  ])("serves the SPA entry point for direct navigation to %s", async (path) => {
    const baseUrl = await startWithWebBuild();
    const response = await fetch(`${baseUrl}${path}`, {
      headers: { accept: "text/html" },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(await response.text()).toContain("ShipSafe demo");
  });

  it("does not turn unknown API requests into HTML", async () => {
    const baseUrl = await startWithWebBuild();
    const response = await fetch(`${baseUrl}/api/not-a-real-route`, {
      headers: { accept: "text/html" },
    });

    // The API router authenticates before resolving unknown API paths.
    // The important same-origin guarantee is that this remains a JSON API
    // response rather than falling through to the React document.
    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toMatchObject({
      error: { code: "unauthenticated", message: "Sign in required." },
    });
  });

  it("does not use the SPA fallback for missing assets", async () => {
    const baseUrl = await startWithWebBuild();
    const response = await fetch(`${baseUrl}/assets/missing.js`);

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
  });

  it("keeps API-only behavior when no web build directory is configured", async () => {
    const deps: AppDeps = {
      authService: serviceStub<AppDeps["authService"]>(),
      sessionService: serviceStub<AppDeps["sessionService"]>(),
      repositoryService: serviceStub<AppDeps["repositoryService"]>(),
      webBaseUrl: "http://localhost:5173",
      secureCookies: false,
    };
    const server = await startServer(createApp(deps));
    servers.push(server);

    const response = await fetch(`${server.baseUrl}/`, {
      headers: { accept: "text/html" },
    });
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
  });
});
