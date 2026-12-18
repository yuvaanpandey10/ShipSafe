import { Router, type NextFunction, type RequestHandler, type Response } from "express";
import { GitHubApiError } from "../integrations/github/github-client.js";
import {
  ReadinessGitHubError,
  ReadinessServiceError,
  type ReadinessInput,
  type ReadinessResult,
  type ReadinessService,
} from "../services/readiness-service.js";
import { sendError } from "./http-errors.js";
import { getAuth, requireAuth } from "./require-auth.js";
import { createAuthenticatedApiRateLimiter } from "./rate-limit.js";
import type { SessionService } from "../services/session-service.js";
import {
  readinessQuerySchema,
  readinessInputSchema,
  readinessResponseSchema,
} from "./readiness-api-schemas.js";

export interface ReadinessRouterDeps {
  readonly sessionService: SessionService;
  readonly readinessService: ReadinessService;
  readonly apiRateLimiter?: RequestHandler;
}

function mapReadinessError(
  error: unknown,
): { status: number; code: string; message: string } | null {
  if (error instanceof ReadinessServiceError) {
    if (error.code === "sign_in_required") {
      return {
        status: 401,
        code: "sign_in_required",
        message: "Sign in again to continue.",
      };
    }

    return {
      status: 404,
      code: "repository_not_selected",
      message: "Select an accessible repository before checking readiness.",
    };
  }

  if (error instanceof ReadinessGitHubError) {
    const cause = error.cause;
    if (cause instanceof GitHubApiError) {
      if (cause.code === "token_revoked") {
        return {
          status: 401,
          code: "token_revoked",
          message:
            "GitHub access expired or was revoked. Reconnect GitHub before checking readiness again.",
        };
      }
      if (cause.code === "rate_limited") {
        return {
          status: 429,
          code: "github_rate_limited",
          message: `GitHub is temporarily rate-limiting the ${error.operation.replace(/_/g, " ")} check. Wait briefly and retry; publishing remains blocked until readiness succeeds.`,
        };
      }
      if (cause.code === "permission_denied") {
        return {
          status: 403,
          code: "github_permission_denied",
          message: `GitHub denied access during the ${error.operation.replace(/_/g, " ")} check. Verify repository access and reconnect GitHub if permissions changed.`,
        };
      }
    }

    return {
      status: 502,
      code: "github_readiness_failed",
      message: `GitHub could not complete the ${error.operation.replace(/_/g, " ")} check after retrying temporary failures. Try again later; publishing remains blocked until readiness succeeds.`,
    };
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

function failReadinessRequest(error: unknown, res: Response, next: NextFunction): void {
  const mapped = mapReadinessError(error);

  if (mapped === null) {
    next(error);
    return;
  }

  if (error instanceof ReadinessGitHubError) {
    const cause = error.cause;
    const upstreamCode =
      cause instanceof GitHubApiError ? cause.code : "unexpected_upstream_error";
    console.error("GitHub readiness request failed:", {
      operation: error.operation,
      upstreamCode,
    });
  } else if (error instanceof GitHubApiError && mapped.status === 502) {
    console.error("GitHub readiness request failed:", { upstreamCode: error.code });
  }

  sendError(res, mapped.status, mapped.code, mapped.message);
}

function toWireResult(result: ReadinessResult): unknown {
  return {
    repository: {
      githubRepoId: result.repository.githubRepoId.toString(),
      fullName: result.repository.fullName,
      defaultBranch: result.repository.defaultBranch,
    },
    checks: result.checks,
    summary: result.summary,
  };
}

function toReadinessInput(input: {
  readonly releaseBranch: string;
  readonly releaseCommitSha: string;
  readonly proposedTag: string;
}): ReadinessInput {
  return {
    releaseBranch: input.releaseBranch,
    releaseCommitSha: input.releaseCommitSha,
    proposedTag: input.proposedTag,
  };
}

export function createReadinessRouter(deps: ReadinessRouterDeps): Router {
  const router = Router();

  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.use(requireAuth(deps.sessionService));
  router.use(deps.apiRateLimiter ?? createAuthenticatedApiRateLimiter());

  router.get("/", async (req, res, next) => {
    const query = readinessQuerySchema.safeParse(req.query);

    if (!query.success) {
      sendError(
        res,
        400,
        "invalid_query",
        "Provide a valid repository ID, release branch, commit SHA, and proposed tag.",
      );
      return;
    }

    const { user } = getAuth(res);

    try {
      const result = await deps.readinessService.get(
        user,
        BigInt(query.data.githubRepoId),
        toReadinessInput(query.data),
      );

      res.json(readinessResponseSchema.parse(toWireResult(result)));
    } catch (error) {
      failReadinessRequest(error, res, next);
    }
  });

  router.post("/recheck", async (req, res, next) => {
    const body = readinessInputSchema.safeParse(req.body);

    if (!body.success) {
      sendError(
        res,
        400,
        "invalid_body",
        "Provide a valid repository ID, release branch, commit SHA, and proposed tag.",
      );
      return;
    }

    const { user } = getAuth(res);

    try {
      const result = await deps.readinessService.recheck(
        user,
        BigInt(body.data.githubRepoId),
        toReadinessInput(body.data),
      );

      res.json(readinessResponseSchema.parse(toWireResult(result)));
    } catch (error) {
      failReadinessRequest(error, res, next);
    }
  });

  return router;
}
