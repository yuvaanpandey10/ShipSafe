import express, { type Express } from "express";
import helmet from "helmet";
import { createApiRouter } from "./routes/api-routes.js";
import { createAuthRouter } from "./routes/auth-routes.js";
import { createDocsRouter } from "./routes/docs-routes.js";
import { errorHandler, notFoundHandler } from "./routes/error-handlers.js";
import { createReadinessRouter } from "./routes/readiness-routes.js";
import {
  createAuthRateLimiter,
  createAuthenticatedApiRateLimiter,
  type RateLimitOptions,
} from "./routes/rate-limit.js";
import { createCsrfOriginGuard } from "./routes/csrf-origin.js";
import type { CommitHistoryService } from "./services/commit-history-service.js";
import type { AuthService } from "./services/auth-service.js";
import type { ReadinessService } from "./services/readiness-service.js";
import type { RepositoryService } from "./services/repository-service.js";
import type { SessionService } from "./services/session-service.js";
import type { ReleaseService } from "./services/release-service.js";
import type { PublishReleaseService } from "./services/publish-release-service.js";
import type { DrainController } from "./lifecycle/drain-controller.js";

export interface AppDeps {
  readonly authService: AuthService;
  readonly sessionService: SessionService;
  readonly repositoryService: RepositoryService;
  readonly readinessService?: ReadinessService;
  readonly commitHistoryService?: CommitHistoryService;
  readonly releaseService?: ReleaseService;
  readonly publishReleaseService?: PublishReleaseService;
  readonly webBaseUrl: string;
  readonly secureCookies: boolean;
  /** Optional built React directory for a same-origin deployment. */
  readonly webDistPath?: string;
  /** Number of trusted reverse-proxy hops. Defaults to 0 (no proxy trust). */
  readonly trustProxyHops?: number;
  /** Override for authenticated expensive-operation rate limits (primarily for tests). */
  readonly apiRateLimit?: RateLimitOptions;
  readonly drainController?: DrainController;
  readonly databaseReadinessCheck?: () => Promise<void>;
}

export function createApp(deps: AppDeps): Express {
  const app = express();

  // Must be set before the auth rate limiter so Express derives req.ip safely.
  app.set("trust proxy", deps.trustProxyHops ?? 0);
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "img-src": ["'self'", "data:", "https://avatars.githubusercontent.com"],
        },
      },
    }),
  );
  app.use(express.json({ limit: "2mb" }));
  if (deps.drainController) app.use(deps.drainController.middleware);

  app.get("/health", (_req, res) => {
    if (deps.drainController?.isDraining()) {
      res.status(503).json({ status: "draining" });
      return;
    }
    res.json({ status: "ok" });
  });
  app.get("/ready", async (_req, res) => {
    if (!deps.databaseReadinessCheck) {
      res.status(503).json({ status: "not_ready", reason: "database_check_unconfigured" });
      return;
    }
    try {
      await deps.databaseReadinessCheck();
      res.json({ status: "ready" });
    } catch {
      res.status(503).json({ status: "not_ready", reason: "database_unavailable" });
    }
  });

  app.use(createDocsRouter());
  app.use("/auth", createAuthRateLimiter(), createAuthRouter(deps));

  const apiRateLimiter = createAuthenticatedApiRateLimiter(deps.apiRateLimit);
  app.use(
    "/api",
    createCsrfOriginGuard(deps.webBaseUrl),
    createApiRouter({
      ...deps,
      apiRateLimiter,
      publishReleaseService:
        deps.publishReleaseService === undefined
          ? undefined
          : {
              publish: (user, releaseId, confirmation) =>
                deps.drainController
                  ? deps.drainController.trackOperation(() =>
                      deps.publishReleaseService!.publish(user, releaseId, confirmation),
                    )
                  : deps.publishReleaseService!.publish(user, releaseId, confirmation),
            },
    }),
  );

  if (deps.readinessService) {
    app.use(
      "/api/readiness",
      createCsrfOriginGuard(deps.webBaseUrl),
      createReadinessRouter({
        sessionService: deps.sessionService,
        readinessService: deps.readinessService,
        apiRateLimiter,
      }),
    );
  }

  if (deps.webDistPath) {
    app.use(express.static(deps.webDistPath, { index: false, fallthrough: true }));

    // Serve each first-class web page on direct requests and refreshes.
    // API and missing asset requests continue to the normal 404 handler.
    app.get(
      [
        "/",
        "/home",
        "/contact",
        "/repositories",
        "/release",
        "/history",
        "/manage-history",
        "/drafts",
        "/archived",
        "/releases/:releaseId",
      ],
      (_req, res, next) => {
        res.sendFile("index.html", { root: deps.webDistPath }, (error) => {
          if (error) next(error);
        });
      },
    );
  }

  if (deps.webDistPath) {
    // Unknown browser routes should reach the React 404 page, not Express's
    // JSON API not-found response. Keep API/auth/health/docs and asset misses
    // on the normal server-side 404 path.
    app.get(/.*/, (req, res, next) => {
      if (
        /^\/(?:api|auth|health|docs)(?:\/|$)/.test(req.path) ||
        /\.[^/]+$/.test(req.path) ||
        !req.accepts("html")
      ) {
        next();
        return;
      }
      res.sendFile("index.html", { root: deps.webDistPath }, (error) => {
        if (error) next(error);
      });
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
