import { Router, type NextFunction, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { buildChangelog } from "../domain/changelog.js";
import { proposeVersion, validateVersionOverride } from "../domain/version-proposal.js";
import {
  CommitHistoryGitHubError,
  CommitHistoryServiceError,
  type CommitHistoryService,
} from "../services/commit-history-service.js";
import {
  GitHubApiError,
  RepositoryServiceError,
  type RepositoryListItem,
  type RepositoryService,
} from "../services/repository-service.js";
import type { SessionService } from "../services/session-service.js";
import { InvalidReleaseTransitionError } from "../domain/release-lifecycle.js";
import { ReleaseServiceError, type ReleaseService } from "../services/release-service.js";
import {
  PublishReleaseServiceError,
  type PublishReleaseService,
} from "../services/publish-release-service.js";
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
import { sendError } from "./http-errors.js";
import { getAuth, requireAuth } from "./require-auth.js";
import { createAuthenticatedApiRateLimiter } from "./rate-limit.js";

export interface ApiRouterDeps {
  readonly sessionService: SessionService;
  readonly repositoryService: RepositoryService;
  readonly commitHistoryService?: CommitHistoryService;
  readonly releaseService?: ReleaseService;
  readonly publishReleaseService?: PublishReleaseService;
  readonly apiRateLimiter?: RequestHandler;
}

interface MappedError {
  readonly status: number;
  readonly code: string;
  readonly message: string;
}

function mapRepositoryError(error: unknown): MappedError | null {
  if (error instanceof CommitHistoryGitHubError) {
    return (
      mapRepositoryError(error.cause) ?? {
        status: 502,
        code: "github_commit_history_failed",
        message: `GitHub could not complete the ${error.operation.replace(/_/g, " ")} request. Try again; commit analysis remains unavailable until it succeeds.`,
      }
    );
  }
  if (error instanceof CommitHistoryServiceError)
    return error.code === "sign_in_required"
      ? { status: 401, code: "sign_in_required", message: "Sign in again to continue." }
      : {
          status: 404,
          code: "repository_not_selected",
          message: "Select an accessible repository first.",
        };
  if (error instanceof RepositoryServiceError) {
    if (error.code === "sign_in_required") {
      return {
        status: 401,
        code: "sign_in_required",
        message: "Sign in again to continue.",
      };
    }
    return { status: 404, code: "repository_not_found", message: "Repository not found." };
  }
  if (error instanceof GitHubApiError) {
    switch (error.code) {
      case "token_revoked":
        return {
          status: 401,
          code: "token_revoked",
          message: "GitHub access was revoked. Sign in again.",
        };
      case "rate_limited":
        return {
          status: 502,
          code: "github_rate_limited",
          message: "GitHub is limiting requests. Try again later.",
        };
      case "github_unavailable":
        return {
          status: 502,
          code: "github_unavailable",
          message: "GitHub is not available. Try again later.",
        };
    }
  }
  return null;
}

/** Known failures get a safe JSON answer. Anything else goes to the error handler (500). */
function failRepositoryRequest(error: unknown, res: Response, next: NextFunction): void {
  const mapped = mapRepositoryError(error);
  if (mapped === null) {
    next(error);
    return;
  }
  if (error instanceof CommitHistoryGitHubError) {
    const cause = error.cause;
    const upstreamCode = cause instanceof GitHubApiError ? cause.code : "unexpected_upstream_error";
    console.error("GitHub commit history request failed:", {
      operation: error.operation,
      upstreamCode,
    });
  } else if (error instanceof GitHubApiError && mapped.status === 502) {
    // Class name only: never the message, a token or anything GitHub sent back.
    console.error("GitHub request failed:", error.name);
  }
  sendError(res, mapped.status, mapped.code, mapped.message);
}

/** Explicit fields only, with the BigInt turned into a string. */
function toWireItem(item: RepositoryListItem): unknown {
  return {
    githubRepoId: item.githubRepoId.toString(),
    fullName: item.fullName,
    defaultBranch: item.defaultBranch,
    selected: item.selected,
  };
}

function getRouteParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export function toReleaseResponse(release: import("../data/release-repository.js").ReleaseRecord) {
  return releaseResponseSchema.parse({
    id: release.id,
    githubRepoId: release.repository.githubRepoId.toString(),
    status: release.status,
    releaseBranch: release.releaseBranch,
    targetCommitSha: release.targetCommitSha,
    version: release.version,
    tag: release.tag,
    changelog: release.changelog,
    readinessSnapshot: release.readinessSnapshot,
    createdAt: release.createdAt.toISOString(),
    updatedAt: release.updatedAt.toISOString(),
    confirmedAt: release.confirmedAt?.toISOString() ?? null,
    tagCreatedAt: release.tagCreatedAt?.toISOString() ?? null,
    publishedAt: release.publishedAt?.toISOString() ?? null,
    failureStage: release.failureStage,
    failureCode: release.failureCode,
  });
}

function failPublishRequest(error: unknown, res: Response, next: NextFunction): void {
  if (error instanceof PublishReleaseServiceError) {
    switch (error.code) {
      case "release_not_found":
        sendError(res, 404, error.code, "The requested release was not found.");
        return;
      case "sign_in_required":
        sendError(res, 401, error.code, "Sign in again to continue.");
        return;
      case "repository_not_selected":
        sendError(res, 404, error.code, "Select an accessible repository first.");
        return;
      case "confirmation_required":
        sendError(res, 400, error.code, "Explicit publish confirmation is required.");
        return;
      case "acknowledgment_required":
        sendError(
          res,
          409,
          error.code,
          "Acknowledge the current readiness warnings before publishing.",
        );
        return;
      case "readiness_blocked":
      case "branch_moved":
      case "tag_conflict":
      case "tag_missing":
      case "release_conflict":
      case "invalid_release_state":
      case "invalid_target_commit":
      case "transition_conflict":
        sendError(
          res,
          409,
          error.code,
          "The release could not be published from its current state.",
        );
        return;
    }
  }
  if (error instanceof ReleaseServiceError || error instanceof InvalidReleaseTransitionError) {
    failReleaseRequest(error, res, next);
    return;
  }
  failRepositoryRequest(error, res, next);
}

function failReleaseRequest(error: unknown, res: Response, next: NextFunction): void {
  if (error instanceof ReleaseServiceError) {
    switch (error.code) {
      case "repository_not_selected":
      case "release_not_found":
        sendError(res, 404, error.code, "The requested release or repository was not found.");
        return;
      case "invalid_cursor":
        sendError(res, 400, error.code, "Provide a valid release history cursor.");
        return;
      case "idempotency_conflict":
      case "transition_conflict":
      case "draft_not_deletable":
      case "history_record_not_deletable":
      case "history_archive_conflict":
        sendError(res, 409, error.code, "The release request conflicts with its saved state.");
        return;
    }
  }
  if (error instanceof InvalidReleaseTransitionError) {
    sendError(res, 409, "invalid_transition", "That release status transition is not allowed.");
    return;
  }
  next(error);
}

export function createApiRouter(deps: ApiRouterDeps): Router {
  const router = Router();

  // Everything under /api needs a signed-in user and is never cached.
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.use(requireAuth(deps.sessionService));
  const apiRateLimiter = deps.apiRateLimiter ?? createAuthenticatedApiRateLimiter();

  router.get("/commits", apiRateLimiter, async (req, res, next) => {
    if (!deps.commitHistoryService) {
      sendError(res, 503, "unavailable", "Commit analysis is unavailable.");
      return;
    }
    const query = z.object({ githubRepoId: z.string().regex(/^\d{1,19}$/) }).safeParse(req.query);
    if (!query.success) {
      sendError(res, 400, "invalid_query", "Provide a valid githubRepoId.");
      return;
    }
    try {
      const { user } = getAuth(res);
      res.json(await deps.commitHistoryService.analyze(user, BigInt(query.data.githubRepoId)));
    } catch (error) {
      failRepositoryRequest(error, res, next);
    }
  });

  router.post("/changelog", (req, res) => {
    const commitSchema = z.object({
      sha: z.string().max(40),
      url: z.string().max(300),
      header: z.string().max(200),
      type: z.string().max(32).nullable(),
      description: z.string().max(300).nullable(),
      compliance: z.enum(["conventional", "non_conventional"]),
      isBreaking: z.boolean(),
      breakingChangeDescriptions: z.array(z.string().max(300)).max(3),
    });
    const body = z.object({ commits: z.array(commitSchema).max(1000) }).safeParse(req.body);
    if (!body.success) {
      sendError(res, 400, "invalid_body", "Provide a valid commit list.");
      return;
    }
    res.json({
      markdown: buildChangelog(body.data.commits.map((commit) => ({ ...commit, message: "" }))),
    });
  });

  router.post("/version-proposal", (req, res) => {
    const body = z
      .object({
        latestVersion: z.string().nullable(),
        commits: z.array(z.object({ type: z.string().nullable(), isBreaking: z.boolean() })),
        firstReleaseBaseline: z.enum(["0.1.0", "1.0.0"]).optional(),
      })
      .safeParse(req.body);
    if (!body.success) {
      sendError(res, 400, "invalid_body", "Provide a valid version proposal request.");
      return;
    }
    try {
      res.json(proposeVersion(body.data));
    } catch {
      sendError(
        res,
        400,
        "invalid_version",
        "Latest release must be a valid stable semantic version.",
      );
    }
  });

  router.post("/version-proposal/validate", (req, res) => {
    const body = z
      .object({
        version: z.string().max(100),
        latestVersion: z.string().nullable(),
      })
      .safeParse(req.body);
    if (!body.success) {
      sendError(res, 400, "invalid_body", "Provide a version and latestVersion.");
      return;
    }
    const error = validateVersionOverride(body.data.version, body.data.latestVersion);
    res.json({
      valid: error === null,
      error,
      version: body.data.version,
      tag: error === null ? `v${body.data.version}` : null,
    });
  });

  // Release records are persisted review intents only. No GitHub writes occur here.
  router.post("/releases", async (req, res, next) => {
    if (!deps.releaseService) {
      sendError(res, 503, "unavailable", "Release management is unavailable.");
      return;
    }
    const body = createReleaseBodySchema.safeParse(req.body);
    if (!body.success) {
      sendError(res, 400, "invalid_body", "Provide a valid release review snapshot.");
      return;
    }
    try {
      const { user } = getAuth(res);
      const release = await deps.releaseService.createDraft(user, {
        ...body.data,
        githubRepoId: BigInt(body.data.githubRepoId),
      });
      res.status(201).json(toReleaseResponse(release));
    } catch (error) {
      failReleaseRequest(error, res, next);
    }
  });

  router.post("/releases/:releaseId/publish", apiRateLimiter, async (req, res, next) => {
    if (!deps.publishReleaseService) {
      sendError(res, 503, "unavailable", "Guided publishing is unavailable.");
      return;
    }
    const body = publishReleaseBodySchema.safeParse(req.body);
    if (!body.success) {
      sendError(
        res,
        400,
        "invalid_body",
        "Confirm publishing and provide acknowledged warning IDs.",
      );
      return;
    }
    try {
      const { user } = getAuth(res);
      const release = await deps.publishReleaseService.publish(
        user,
        getRouteParam(req.params.releaseId),
        body.data,
      );
      res.json(toReleaseResponse(release));
    } catch (error) {
      failPublishRequest(error, res, next);
    }
  });

  router.get("/releases", async (req, res, next) => {
    if (!deps.releaseService) {
      sendError(res, 503, "unavailable", "Release management is unavailable.");
      return;
    }
    const query = releaseHistoryQuerySchema.safeParse(req.query);
    if (!query.success) {
      sendError(res, 400, "invalid_query", "Provide valid release history filters.");
      return;
    }
    try {
      const { user } = getAuth(res);
      const page = await deps.releaseService.list(user, {
        ...(query.data.githubRepoId === undefined
          ? {}
          : { githubRepoId: BigInt(query.data.githubRepoId) }),
        limit: Number(query.data.limit ?? "20"),
        ...(query.data.cursor === undefined ? {} : { cursor: query.data.cursor }),
        ...(query.data.includeArchived === "true" ? { includeArchived: true } : {}),
      });
      res.json(
        releaseHistoryResponseSchema.parse({
          releases: page.releases.map((release) => ({
            id: release.id,
            githubRepoId: release.repository.githubRepoId.toString(),
            repositoryName: release.repository.fullName,
            status: release.status,
            version: release.version,
            tag: release.tag,
            targetCommitSha: release.targetCommitSha,
            createdAt: release.createdAt.toISOString(),
            publishedAt: release.publishedAt?.toISOString() ?? null,
            archivedAt: release.archivedAt?.toISOString() ?? null,
            githubReleaseUrl:
              release.status === "PUBLISHED"
                ? `https://github.com/${release.repository.fullName}/releases/tag/${encodeURIComponent(
                    release.tag,
                  )}`
                : null,
            failureStage: release.failureStage,
            failureCode: release.failureCode,
          })),
          hasMore: page.hasMore,
          nextCursor: page.nextCursor,
        }),
      );
    } catch (error) {
      failReleaseRequest(error, res, next);
    }
  });

  router.delete("/releases/drafts", async (_req, res, next) => {
    if (!deps.releaseService) {
      sendError(res, 503, "unavailable", "Release management is unavailable.");
      return;
    }
    try {
      const { user } = getAuth(res);
      const deletedCount = await deps.releaseService.deleteAllDrafts(user);
      res.json({ deletedCount });
    } catch (error) {
      failReleaseRequest(error, res, next);
    }
  });

  router.post("/releases/:releaseId/archive", async (req, res, next) => {
    if (!deps.releaseService) {
      sendError(res, 503, "unavailable", "Release management is unavailable.");
      return;
    }
    try {
      const { user } = getAuth(res);
      await deps.releaseService.archivePublished(user, getRouteParam(req.params.releaseId));
      res.status(204).end();
    } catch (error) {
      failReleaseRequest(error, res, next);
    }
  });

  router.post("/releases/:releaseId/restore", async (req, res, next) => {
    if (!deps.releaseService) {
      sendError(res, 503, "unavailable", "Release management is unavailable.");
      return;
    }
    try {
      const { user } = getAuth(res);
      await deps.releaseService.restorePublished(user, getRouteParam(req.params.releaseId));
      res.status(204).end();
    } catch (error) {
      failReleaseRequest(error, res, next);
    }
  });

  router.delete("/releases/history", async (_req, res, next) => {
    if (!deps.releaseService) {
      sendError(res, 503, "unavailable", "Release management is unavailable.");
      return;
    }
    try {
      const { user } = getAuth(res);
      const deletedCount = await deps.releaseService.clearEligibleHistory(user);
      res.json({ deletedCount });
    } catch (error) {
      failReleaseRequest(error, res, next);
    }
  });

  router.delete("/releases/:releaseId", async (req, res, next) => {
    if (!deps.releaseService) {
      sendError(res, 503, "unavailable", "Release management is unavailable.");
      return;
    }
    try {
      const { user } = getAuth(res);
      await deps.releaseService.deleteHistoryRecord(user, getRouteParam(req.params.releaseId));
      res.status(204).end();
    } catch (error) {
      failReleaseRequest(error, res, next);
    }
  });

  router.get("/releases/:releaseId", async (req, res, next) => {
    if (!deps.releaseService) {
      sendError(res, 503, "unavailable", "Release management is unavailable.");
      return;
    }
    try {
      const { user } = getAuth(res);
      const release = await deps.releaseService.get(user, getRouteParam(req.params.releaseId));
      res.json(toReleaseResponse(release));
    } catch (error) {
      failReleaseRequest(error, res, next);
    }
  });

  router.get("/me", (_req, res) => {
    const { user } = getAuth(res);
    // Explicit fields only: nothing else on the user object can reach the browser.
    res.json(
      meResponseSchema.parse({
        id: user.id,
        githubId: user.githubId.toString(),
        username: user.username,
        avatarUrl: user.avatarUrl,
      }),
    );
  });

  router.get("/repositories", apiRateLimiter, async (req, res, next) => {
    const query = repositoryListQuerySchema.safeParse(req.query);
    if (!query.success) {
      sendError(res, 400, "invalid_query", "Invalid query.");
      return;
    }
    const { user } = getAuth(res);
    try {
      const items = await deps.repositoryService.list(user, query.data.query);
      res.json(repositoryListResponseSchema.parse({ repositories: items.map(toWireItem) }));
    } catch (error) {
      failRepositoryRequest(error, res, next);
    }
  });

  // State-changing, so POST only (the session cookie is SameSite=Lax).
  router.post("/repositories/select", async (req, res, next) => {
    const body = selectRepositoryBodySchema.safeParse(req.body);
    if (!body.success) {
      sendError(res, 400, "invalid_body", "Body must be JSON with a githubRepoId string.");
      return;
    }
    const { user } = getAuth(res);
    try {
      const item = await deps.repositoryService.select(user, BigInt(body.data.githubRepoId));
      res.json(repositoryItemSchema.parse(toWireItem(item)));
    } catch (error) {
      failRepositoryRequest(error, res, next);
    }
  });

  return router;
}
