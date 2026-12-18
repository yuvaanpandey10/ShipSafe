import { describe, expect, it } from "vitest";
import { buildOpenApiDocument, type OpenApiDocument } from "./openapi-document.js";

function operationsOf(doc: OpenApiDocument): string[] {
  return Object.entries(doc.paths)
    .flatMap(([path, item]) => Object.keys(item).map((method) => `${method.toUpperCase()} ${path}`))
    .sort();
}

describe("buildOpenApiDocument", () => {
  it("is an OpenAPI 3.1 document", () => {
    const doc = buildOpenApiDocument();

    expect(doc.openapi).toBe("3.1.0");
    expect(doc.info.title).toBe("ShipSafe API");
  });

  it("documents every endpoint of the API", () => {
    const expected = [
      "GET /health",
      "GET /auth/github",
      "GET /auth/github/callback",
      "POST /auth/logout",
      "GET /api/me",
      "GET /api/repositories",
      "POST /api/repositories/select",
      "POST /api/releases",
      "GET /api/releases",
      "GET /api/releases/{releaseId}",
      "DELETE /api/releases/{releaseId}",
      "DELETE /api/releases/drafts",
      "DELETE /api/releases/history",
      "POST /api/releases/{releaseId}/archive",
      "POST /api/releases/{releaseId}/restore",
      "POST /api/releases/{releaseId}/publish",

      "GET /api/commits",
      "POST /api/changelog",
      "POST /api/version-proposal",
      "POST /api/version-proposal/validate",
      "GET /api/readiness",
      "POST /api/readiness/recheck",
    ];

    expect(operationsOf(buildOpenApiDocument())).toEqual([...expected].sort());
  });

  it("documents the exact default-branch head returned by commit analysis", () => {
    const doc = buildOpenApiDocument();

    expect(doc.paths).toMatchObject({
      "/api/commits": {
        get: {
          responses: {
            "200": {
              content: {
                "application/json": {
                  schema: {
                    required: expect.arrayContaining(["latestCommitSha"]),
                    properties: {
                      latestCommitSha: { type: "string", pattern: "^[0-9a-f]{40}$" },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
  });

  it("marks the /api endpoints as needing the session cookie", () => {
    const doc = buildOpenApiDocument();
    const secured = [{ cookieAuth: [] }];

    expect(doc.paths).toMatchObject({
      "/api/me": { get: { security: secured } },
      "/api/repositories": { get: { security: secured } },
      "/api/repositories/select": { post: { security: secured } },
      "/api/releases": { get: { security: secured }, post: { security: secured } },
      "/api/releases/{releaseId}": { get: { security: secured }, delete: { security: secured } },
      "/api/releases/drafts": { delete: { security: secured } },
      "/api/releases/history": { delete: { security: secured } },
      "/api/releases/{releaseId}/archive": { post: { security: secured } },
      "/api/releases/{releaseId}/restore": { post: { security: secured } },
      "/api/releases/{releaseId}/publish": { post: { security: secured } },

      "/api/changelog": { post: { security: secured } },
      "/api/version-proposal": { post: { security: secured } },
      "/api/version-proposal/validate": { post: { security: secured } },
      "/api/readiness": { get: { security: secured } },
      "/api/readiness/recheck": { post: { security: secured } },
    });
    expect(doc.components).toMatchObject({
      securitySchemes: { cookieAuth: { type: "apiKey", in: "cookie", name: "shipsafe_session" } },
    });
  });

  it("takes its schemas from the Zod schemas, so the rules match the code", () => {
    const doc = buildOpenApiDocument();

    expect(doc.components).toMatchObject({
      schemas: {
        RepositoryItem: {
          properties: { githubRepoId: { type: "string", pattern: "^\\d+$" } },
        },
        SelectRepositoryRequest: {
          properties: { githubRepoId: { type: "string", pattern: "^\\d{1,19}$" } },
        },
      },
    });
    expect(doc.paths).toMatchObject({
      "/api/repositories": {
        get: { parameters: [{ name: "query", in: "query", schema: { maxLength: 100 } }] },
      },
    });
  });

  it("only uses $ref links that point at a defined schema", () => {
    const doc = buildOpenApiDocument();
    const names = Object.keys(doc.components.schemas);
    const prefix = "#/components/schemas/";
    const refs = [...JSON.stringify(doc).matchAll(/"\$ref":"([^"]+)"/g)].map(
      (match) => match[1] ?? "",
    );

    expect(refs.length).toBeGreaterThan(0);
    for (const target of refs) {
      expect(target.startsWith(prefix)).toBe(true);
      expect(names).toContain(target.slice(prefix.length));
    }
  });

  it("survives a JSON round trip, so it can be served as JSON", () => {
    const doc = buildOpenApiDocument();

    expect(JSON.parse(JSON.stringify(doc))).toEqual(doc);
  });
});
