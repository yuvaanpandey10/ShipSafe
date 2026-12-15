import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp, type AppDeps } from "../app.js";
import { startServer } from "../test-support/start-server.js";
import { buildOpenApiDocument } from "./openapi-document.js";

function serviceStub<T>(): T {
  return new Proxy(
    {},
    {
      get: () => async () => ({}),
    },
  ) as unknown as T;
}

function createTestApp() {
  const deps: AppDeps = {
    authService: serviceStub<AppDeps["authService"]>(),
    sessionService: serviceStub<AppDeps["sessionService"]>(),
    repositoryService: serviceStub<AppDeps["repositoryService"]>(),
    webBaseUrl: "http://localhost:5173",
    secureCookies: false,
  };

  return createApp(deps);
}

let baseUrl = "";
let closeServer: (() => Promise<void>) | undefined;

beforeAll(async () => {
  const server = await startServer(createTestApp());
  baseUrl = server.baseUrl;
  closeServer = server.close;
});

afterAll(async () => {
  await closeServer?.();
});

describe("documentation routes", () => {
  it("serves the OpenAPI document without a session", async () => {
    const response = await fetch(`${baseUrl}/openapi.json`);

    expect(response.status).toBe(200);

    const document = (await response.json()) as {
      openapi: string;
      info: { title: string };
    };

    expect(document.openapi).toBe("3.1.0");
    expect(document.info.title).toBe("ShipSafe API");
  });

  it("serves Swagger UI without inline scripts or weakened script CSP", async () => {
    const response = await fetch(`${baseUrl}/docs`);

    expect(response.status).toBe(200);

    const html = await response.text();

    expect(html).toContain("/docs/assets/swagger-ui.css");
    expect(html).toContain("/docs/assets/swagger-ui-bundle.js");
    expect(html).toContain("/docs/swagger-init.js");

    const scripts = html.match(/<script\b[^>]*>/gi) ?? [];

    expect(scripts).toHaveLength(2);
    expect(scripts.every((script) => /\bsrc=/.test(script))).toBe(true);

    const csp = response.headers.get("content-security-policy") ?? "";

    // Validate script-src, not the entire CSP header.
    // Helmet's default style-src separately permits unsafe-inline.
    const scriptDirective = csp
      .split(";")
      .map((directive) => directive.trim())
      .find((directive) => directive.startsWith("script-src "));

    expect(scriptDirective).toBe("script-src 'self'");
    expect(scriptDirective).not.toContain("unsafe-inline");
  });

  it("serves the separate Swagger initialization script", async () => {
    const response = await fetch(`${baseUrl}/docs/swagger-init.js`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("javascript");

    expect(await response.text()).toContain(
      'SwaggerUIBundle({ url: "/openapi.json", dom_id: "#swagger-ui" });',
    );
  });

  it("serves the two Swagger UI files", async () => {
    const css = await fetch(`${baseUrl}/docs/assets/swagger-ui.css`);
    const js = await fetch(`${baseUrl}/docs/assets/swagger-ui-bundle.js`);

    expect(css.status).toBe(200);
    expect(css.headers.get("content-type")).toContain("text/css");
    expect((await css.text()).length).toBeGreaterThan(0);

    expect(js.status).toBe(200);
    expect(js.headers.get("content-type")).toContain("javascript");
    expect((await js.text()).length).toBeGreaterThan(0);
  });

  it("rejects files outside the asset allowlist with the JSON error shape", async () => {
    const response = await fetch(`${baseUrl}/docs/assets/package.json`);

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      error: {
        code: "not_found",
        message: "Not found.",
      },
    });
  });

  it("registers every documented operation on the real app", async () => {
    const document = buildOpenApiDocument();

    for (const [path, pathItem] of Object.entries(document.paths)) {
      for (const method of Object.keys(pathItem)) {
        const requestMethod = method.toUpperCase();
        const requestPath = path.replace(/\{[^}]+\}/g, "sample");

        const init: RequestInit = {
          method: requestMethod,
          redirect: "manual",
        };

        if (requestMethod === "POST") {
          init.headers = { "content-type": "application/json" };
          init.body = "{}";
        }

        const response = await fetch(`${baseUrl}${requestPath}`, init);

        expect(response.status, `${requestMethod} ${requestPath} must be registered`).not.toBe(404);
      }
    }
  });
});
