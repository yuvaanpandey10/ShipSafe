import { z } from "zod";
import {
  meResponseSchema,
  repositoryItemSchema,
  repositoryListQuerySchema,
  repositoryListResponseSchema,
  selectRepositoryBodySchema,
  createReleaseBodySchema,
  releaseResponseSchema,
  publishReleaseBodySchema,
  releaseHistoryQuerySchema,
  releaseHistoryResponseSchema,
} from "./api-schemas.js";
import { SESSION_COOKIE } from "./cookies.js";
import {
  readinessInputSchema,
  readinessQuerySchema,
  readinessResponseSchema,
} from "./readiness-api-schemas.js";

export const API_VERSION = "0.1.0";

export interface OpenApiDocument {
  readonly openapi: "3.1.0";
  readonly info: {
    readonly title: string;
    readonly version: string;
    readonly description: string;
  };
  readonly paths: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  readonly components: {
    readonly schemas: Readonly<Record<string, unknown>>;
    readonly securitySchemes: Readonly<Record<string, unknown>>;
  };
}

/** The shape of every API error. It matches sendError in http-errors.ts. */
const apiErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

/** JSON Schema made from a Zod schema. OpenAPI 3.1 sets the dialect itself, so $schema is dropped. */
function jsonSchemaOf(schema: z.ZodType): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(z.toJSONSchema(schema)).filter(([key]) => key !== "$schema"),
  );
}

function ref(name: string): { $ref: string } {
  return { $ref: `#/components/schemas/${name}` };
}

function jsonContent(schemaName: string) {
  return { content: { "application/json": { schema: ref(schemaName) } } };
}

function errorResponse(description: string) {
  return { description, ...jsonContent("ApiError") };
}

const signedIn = [{ cookieAuth: [] }];

const unauthorized = errorResponse(
  "Not signed in, or GitHub access was revoked (sign_in_required, token_revoked). Sign in again.",
);
const githubFailure = errorResponse(
  "GitHub is limiting requests or is not available (github_rate_limited, github_unavailable).",
);
const rateLimited = errorResponse("Too many requests (rate_limited). Try again later.");

/** Builds the OpenAPI document. Data schemas come from the Zod schemas the routes already use. */
export function buildOpenApiDocument(): OpenApiDocument {
  return {
    openapi: "3.1.0",
    info: {
      title: "ShipSafe API",
      version: API_VERSION,
      description:
        "ShipSafe checks whether a repository is ready to release. Sign in with GitHub in the browser first: the API uses a session cookie. Errors always look like { error: { code, message } }. An unexpected failure returns 500 internal_error.",
    },
    paths: {
      "/health": {
        get: {
          tags: ["System"],
          summary: "Health check",
          responses: {
            "200": {
              description: "The API is running.",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: { status: { const: "ok" } },
                    required: ["status"],
                  },
                },
              },
              "/ready": {
                get: {
                  tags: ["System"],
                  summary: "Database readiness check",
                  responses: {
                    "200": {
                      description: "The API process can query PostgreSQL.",
                      content: {
                        "application/json": {
                          schema: {
                            type: "object",
                            properties: { status: { const: "ready" } },
                            required: ["status"],
                          },
                        },
                      },
                    },
                    "503": {
                      description: "The database is unavailable or readiness is unconfigured.",
                      content: {
                        "application/json": {
                          schema: {
                            type: "object",
                            properties: {
                              status: { const: "not_ready" },
                              reason: { type: "string" },
                            },
                            required: ["status", "reason"],
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      "/auth/github": {
        get: {
          tags: ["Auth"],
          summary: "Start GitHub sign-in",
          description:
            "Sets a short-lived OAuth state cookie and redirects to GitHub. Open it in a browser: it is not a JSON endpoint.",
          responses: {
            "302": {
              description: "Redirect to GitHub's authorization page.",
              headers: { Location: { schema: { type: "string" } } },
            },
            "429": rateLimited,
          },
        },
      },
      "/auth/github/callback": {
        get: {
          tags: ["Auth"],
          summary: "Finish GitHub sign-in",
          description:
            "GitHub redirects here. The state is checked against the state cookie. On success a session cookie is set. The browser is always redirected: to the web app on success, or to /sign-in?error=<code> on failure.",
          parameters: [
            {
              name: "code",
              in: "query",
              required: false,
              schema: { type: "string", minLength: 1, maxLength: 512 },
            },
            {
              name: "state",
              in: "query",
              required: false,
              schema: { type: "string", minLength: 1, maxLength: 512 },
            },
            {
              name: "error",
              in: "query",
              required: false,
              schema: { type: "string", maxLength: 100 },
            },
          ],
          responses: {
            "302": {
              description: "Redirect to the web app.",
              headers: { Location: { schema: { type: "string" } } },
            },
            "429": rateLimited,
          },
        },
      },
      "/auth/logout": {
        post: {
          tags: ["Auth"],
          summary: "Sign out",
          description:
            "Ends the session and clears the session cookie. POST only, so a link on another site cannot sign someone out.",
          responses: {
            "204": { description: "Signed out. Also returned when there was no session." },
            "429": rateLimited,
          },
        },
      },
      "/api/me": {
        get: {
          tags: ["User"],
          summary: "The signed-in user",
          security: signedIn,
          responses: {
            "200": { description: "The signed-in user.", ...jsonContent("Me") },
            "401": unauthorized,
          },
        },
      },
      "/api/repositories": {
        get: {
          tags: ["Repositories"],
          summary: "List repositories you can release from",
          description:
            "Read live from GitHub: only repositories where you can push. At most 300 repositories are read, so a very large account may not see them all.",
          security: signedIn,
          parameters: [
            {
              name: "query",
              in: "query",
              required: false,
              description: "Case-insensitive text that the full name (owner/name) must contain.",
              schema: jsonSchemaOf(repositoryListQuerySchema.shape.query),
            },
          ],
          responses: {
            "200": { description: "The matching repositories.", ...jsonContent("RepositoryList") },
            "400": errorResponse("Invalid query (invalid_query)."),
            "401": unauthorized,
            "502": githubFailure,
          },
        },
      },
      "/api/repositories/select": {
        post: {
          tags: ["Repositories"],
          summary: "Select a repository",
          description:
            "Saves the repository for the signed-in user. Name and default branch are read from GitHub, never from the request. Selecting the same repository again only refreshes them.",
          security: signedIn,
          requestBody: {
            required: true,
            content: { "application/json": { schema: ref("SelectRepositoryRequest") } },
          },
          responses: {
            "200": { description: "The selected repository.", ...jsonContent("RepositoryItem") },
            "400": errorResponse(
              "Invalid body (invalid_body). Send JSON with a githubRepoId string.",
            ),
            "401": unauthorized,
            "404": errorResponse(
              "Not in your list, or you cannot push to it (repository_not_found).",
            ),
            "502": githubFailure,
          },
        },
      },
      "/api/releases": {
        get: {
          tags: ["Releases"],
          summary: "List your saved release history",
          description:
            "Returns a bounded newest-first page of releases owned by the signed-in user. Archived records are hidden by default; set includeArchived=true to include them. An optional repository filter and owner-scoped cursor can be used to page through history.",
          security: signedIn,
          parameters: [
            {
              name: "githubRepoId",
              in: "query",
              required: false,
              schema: jsonSchemaOf(releaseHistoryQuerySchema.shape.githubRepoId),
            },
            {
              name: "limit",
              in: "query",
              required: false,
              schema: jsonSchemaOf(releaseHistoryQuerySchema.shape.limit),
            },
            {
              name: "cursor",
              in: "query",
              required: false,
              schema: jsonSchemaOf(releaseHistoryQuerySchema.shape.cursor),
            },
            {
              name: "includeArchived",
              in: "query",
              required: false,
              schema: jsonSchemaOf(releaseHistoryQuerySchema.shape.includeArchived),
            },
          ],
          responses: {
            "200": {
              description: "A page of owned release history.",
              ...jsonContent("ReleaseHistory"),
            },
            "400": errorResponse("Invalid history filter or cursor."),
            "401": unauthorized,
          },
        },
        post: {
          tags: ["Releases"],
          summary: "Create an idempotent release review draft",
          description:
            "Persists the reviewed release intent and readiness snapshot. Does not create a Git tag or GitHub Release.",
          security: signedIn,
          requestBody: {
            required: true,
            content: { "application/json": { schema: ref("CreateReleaseRequest") } },
          },
          responses: {
            "201": { description: "Saved release draft.", ...jsonContent("Release") },
            "400": errorResponse("Invalid release review snapshot."),
            "401": unauthorized,
            "404": errorResponse("Repository is not selected."),
            "409": errorResponse("Idempotency key conflicts with an existing release."),
          },
        },
      },
      "/api/releases/{releaseId}/publish": {
        post: {
          tags: ["Releases"],
          summary: "Confirm and publish a saved release",
          description:
            "Re-checks readiness and the saved branch target immediately before GitHub writes. Creates or safely recovers the annotated tag and GitHub Release. The request accepts confirmation and warning IDs only; release intent is always loaded from the signed-in owner's saved record.",
          security: signedIn,
          parameters: [
            { name: "releaseId", in: "path", required: true, schema: { type: "string" } },
          ],
          requestBody: {
            required: true,
            content: { "application/json": { schema: ref("PublishReleaseRequest") } },
          },
          responses: {
            "200": {
              description: "Published or safely recovered release.",
              ...jsonContent("Release"),
            },
            "400": errorResponse("Invalid body or missing confirmation."),
            "401": unauthorized,
            "404": errorResponse("Release or selected repository not found."),
            "409": errorResponse("Readiness, branch, tag, release, or lifecycle conflict."),
            "502": githubFailure,
          },
        },
      },
      "/api/releases/drafts": {
        delete: {
          tags: ["Releases"],
          summary: "Delete all of your saved review drafts",
          description:
            "Deletes only REVIEW-state drafts owned by the signed-in user. Published releases, GitHub tags, and in-progress or failed attempts are not changed.",
          security: signedIn,
          responses: {
            "200": {
              description: "Number of review drafts deleted.",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["deletedCount"],
                    properties: { deletedCount: { type: "integer", minimum: 0 } },
                  },
                },
              },
            },
            "401": unauthorized,
          },
        },
      },
      "/api/releases/history": {
        delete: {
          tags: ["Releases"],
          summary: "Clear eligible release history",
          description:
            "Permanently deletes all REVIEW drafts and PUBLISHED history records owned by the signed-in user across repositories. In-progress and recoverable attempts are retained. GitHub Releases and tags are never changed.",
          security: signedIn,
          responses: {
            "200": {
              description: "Number of eligible ShipSafe history records deleted.",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["deletedCount"],
                    properties: { deletedCount: { type: "integer", minimum: 0 } },
                  },
                },
              },
            },
            "401": unauthorized,
          },
        },
      },
      "/api/releases/{releaseId}/archive": {
        post: {
          tags: ["Releases"],
          summary: "Archive a published history record",
          description:
            "Hides an owned PUBLISHED record from default ShipSafe history. Does not change GitHub.",
          security: signedIn,
          parameters: [
            { name: "releaseId", in: "path", required: true, schema: { type: "string" } },
          ],
          responses: {
            "204": { description: "Published history record archived." },
            "401": unauthorized,
            "404": errorResponse("Release not found."),
            "409": errorResponse("Only an unarchived PUBLISHED record can be archived."),
          },
        },
      },
      "/api/releases/{releaseId}/restore": {
        post: {
          tags: ["Releases"],
          summary: "Restore an archived published history record",
          description:
            "Returns an owned archived PUBLISHED record to default ShipSafe history. Does not change GitHub.",
          security: signedIn,
          parameters: [
            { name: "releaseId", in: "path", required: true, schema: { type: "string" } },
          ],
          responses: {
            "204": { description: "Published history record restored." },
            "401": unauthorized,
            "404": errorResponse("Release not found."),
            "409": errorResponse("Only an archived PUBLISHED record can be restored."),
          },
        },
      },
      "/api/releases/{releaseId}": {
        get: {
          tags: ["Releases"],
          summary: "Get an owned release history record",
          security: signedIn,
          parameters: [
            { name: "releaseId", in: "path", required: true, schema: { type: "string" } },
          ],
          responses: {
            "200": { description: "Saved release draft.", ...jsonContent("Release") },
            "401": unauthorized,
            "404": errorResponse("Release not found."),
          },
        },
        delete: {
          tags: ["Releases"],
          summary: "Delete one eligible ShipSafe history record",
          description:
            "Permanently removes an owned REVIEW draft or PUBLISHED history record from ShipSafe only. It does not delete the GitHub Release, tag, repository, or source code. In-progress and recoverable attempts are protected.",
          security: signedIn,
          parameters: [
            { name: "releaseId", in: "path", required: true, schema: { type: "string" } },
          ],
          responses: {
            "204": { description: "The eligible ShipSafe history record was deleted." },
            "401": unauthorized,
            "404": errorResponse("Release not found."),
            "409": errorResponse(
              "Only REVIEW drafts and PUBLISHED history records can be deleted.",
            ),
          },
        },
      },

      "/api/changelog": {
        post: {
          tags: ["Commits"],
          summary: "Generate a changelog draft from analyzed commits",
          security: signedIn,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["commits"],
                  properties: { commits: { type: "array", items: { type: "object" } } },
                },
              },
            },
          },
          responses: {
            "200": { description: "Generated Markdown changelog draft." },
            "400": errorResponse("Invalid commit list."),
            "401": unauthorized,
          },
        },
      },
      "/api/version-proposal": {
        post: {
          tags: ["Releases"],
          summary: "Propose the next semantic version",
          security: signedIn,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["latestVersion", "commits"],
                  properties: {
                    latestVersion: { type: ["string", "null"] },
                    commits: {
                      type: "array",
                      items: {
                        type: "object",
                        required: ["type", "isBreaking"],
                        properties: {
                          type: { type: ["string", "null"] },
                          isBreaking: { type: "boolean" },
                        },
                      },
                    },
                    firstReleaseBaseline: { enum: ["0.1.0", "1.0.0"] },
                  },
                },
              },
            },
          },
          responses: {
            "200": { description: "Deterministic version proposal." },
            "400": errorResponse("Invalid proposal input."),
            "401": unauthorized,
          },
        },
      },
      "/api/version-proposal/validate": {
        post: {
          tags: ["Releases"],
          summary: "Validate a version override",
          security: signedIn,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["version", "latestVersion"],
                  properties: {
                    version: { type: "string" },
                    latestVersion: { type: ["string", "null"] },
                  },
                },
              },
            },
          },
          responses: {
            "200": { description: "Override validation result." },
            "400": errorResponse("Invalid request body."),
            "401": unauthorized,
          },
        },
      },
      "/api/commits": {
        get: {
          tags: ["Commits"],
          summary: "Analyze selected repository commit history",
          description:
            "Reads commits since the latest release tag, or bounded available history when no release exists. Non-conventional commits are warnings only.",
          security: signedIn,
          parameters: [
            { name: "githubRepoId", in: "query", required: true, schema: { type: "string" } },
          ],
          responses: {
            "200": {
              description: "Commit analysis, exact default-branch head, and compliance summary.",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: [
                      "repository",
                      "latestReleaseTag",
                      "latestCommitSha",
                      "commits",
                      "summary",
                      "truncated",
                      "totalAvailable",
                    ],
                    properties: {
                      repository: {
                        type: "object",
                        required: ["githubRepoId", "fullName", "defaultBranch"],
                        properties: {
                          githubRepoId: { type: "string" },
                          fullName: { type: "string" },
                          defaultBranch: { type: "string" },
                        },
                      },
                      latestReleaseTag: { type: ["string", "null"] },
                      latestCommitSha: { type: "string", pattern: "^[0-9a-f]{40}$" },
                      commits: {
                        type: "array",
                        items: {
                          type: "object",
                          required: [
                            "sha",
                            "message",
                            "url",
                            "compliance",
                            "parseStatus",
                            "isBreaking",
                          ],
                          properties: {
                            sha: { type: "string", pattern: "^[0-9a-f]{40}$" },
                            message: { type: "string" },
                            authorName: { type: ["string", "null"] },
                            authoredAt: { type: ["string", "null"], format: "date-time" },
                            url: { type: "string", format: "uri" },
                            header: { type: "string" },
                            compliance: { enum: ["conventional", "non_conventional"] },
                            parseStatus: { enum: ["valid", "malformed", "non_conventional"] },
                            type: { type: ["string", "null"] },
                            scope: { type: ["string", "null"] },
                            description: { type: ["string", "null"] },
                            isBreaking: { type: "boolean" },
                            breakingChangeDescriptions: {
                              type: "array",
                              items: { type: "string" },
                            },
                            reason: { type: ["string", "null"] },
                          },
                        },
                      },
                      summary: {
                        type: "object",
                        required: [
                          "total",
                          "conventional",
                          "nonConventional",
                          "compliancePercent",
                          "breaking",
                        ],
                        properties: {
                          total: { type: "integer" },
                          conventional: { type: "integer" },
                          nonConventional: { type: "integer" },
                          compliancePercent: { type: "integer", minimum: 0, maximum: 100 },
                          breaking: { type: "integer" },
                        },
                      },
                      truncated: { type: "boolean" },
                      totalAvailable: { type: "integer", minimum: 0 },
                    },
                  },
                },
              },
            },
            "400": errorResponse("Invalid query."),
            "401": unauthorized,
            "404": errorResponse("Repository is not selected or accessible."),
            "502": githubFailure,
          },
        },
      },
      "/api/readiness": {
        get: {
          tags: ["Readiness"],
          summary: "Check repository release readiness",
          description:
            "Runs the five available readiness checks against live GitHub data for the selected repository.",
          security: signedIn,
          parameters: [
            {
              name: "githubRepoId",
              in: "query",
              required: true,
              schema: jsonSchemaOf(readinessQuerySchema.shape.githubRepoId),
            },
            {
              name: "releaseBranch",
              in: "query",
              required: true,
              schema: jsonSchemaOf(readinessQuerySchema.shape.releaseBranch),
            },
            {
              name: "releaseCommitSha",
              in: "query",
              required: true,
              schema: jsonSchemaOf(readinessQuerySchema.shape.releaseCommitSha),
            },
            {
              name: "proposedTag",
              in: "query",
              required: true,
              schema: jsonSchemaOf(readinessQuerySchema.shape.proposedTag),
            },
          ],
          responses: {
            "200": {
              description: "Repository readiness result.",
              ...jsonContent("ReadinessResult"),
            },
            "400": errorResponse("Invalid query (invalid_query)."),
            "401": unauthorized,
            "404": errorResponse("Repository is not selected or is not accessible."),
            "502": githubFailure,
          },
        },
      },
      "/api/readiness/recheck": {
        post: {
          tags: ["Readiness"],
          summary: "Re-check repository release readiness",
          description:
            "Invalidates the cached repository read before fetching fresh GitHub data and running the readiness checks.",
          security: signedIn,
          requestBody: {
            required: true,
            content: { "application/json": { schema: ref("ReadinessRequest") } },
          },
          responses: {
            "200": {
              description: "Updated repository readiness result.",
              ...jsonContent("ReadinessResult"),
            },
            "400": errorResponse("Invalid body (invalid_body)."),
            "401": unauthorized,
            "404": errorResponse("Repository is not selected or is not accessible."),
            "502": githubFailure,
          },
        },
      },
    },
    components: {
      schemas: {
        Me: jsonSchemaOf(meResponseSchema),
        RepositoryItem: jsonSchemaOf(repositoryItemSchema),
        RepositoryList: jsonSchemaOf(repositoryListResponseSchema),
        SelectRepositoryRequest: jsonSchemaOf(selectRepositoryBodySchema),
        CreateReleaseRequest: jsonSchemaOf(createReleaseBodySchema),
        PublishReleaseRequest: jsonSchemaOf(publishReleaseBodySchema),
        Release: jsonSchemaOf(releaseResponseSchema),
        ReleaseHistory: jsonSchemaOf(releaseHistoryResponseSchema),
        ReadinessRequest: jsonSchemaOf(readinessInputSchema),
        ReadinessResult: jsonSchemaOf(readinessResponseSchema),
        ApiError: jsonSchemaOf(apiErrorSchema),
      },
      securitySchemes: {
        cookieAuth: {
          type: "apiKey",
          in: "cookie",
          name: SESSION_COOKIE,
          description: "Session cookie set after signing in with GitHub (/auth/github).",
        },
      },
    },
  };
}
