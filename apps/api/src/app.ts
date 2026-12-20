import express, { type Express } from "express";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import helmet from "helmet";
import { createApiRouter, toReleaseResponse } from "./routes/api-routes.js";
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
import { SESSION_COOKIE, readCookie } from "./routes/cookies.js";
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

    type SsrRenderer = {
      render(
        url: string,
        user: { id: string; githubId: string; username: string; avatarUrl: string } | null,
        error: string | null,
        repositories?: Array<{
          githubRepoId: string;
          fullName: string;
          defaultBranch: string;
          selected: boolean;
        }>,
        release?: unknown,
        releaseError?: string | null,
      ): {
        html: string;
        initialData: {
          user: unknown;
          pathname: string;
          error: string | null;
          repositories?: unknown[];
        };
      };
    };
    let rendererPromise: Promise<SsrRenderer> | undefined;
    const getRenderer = () => {
      rendererPromise ??= import(
        pathToFileURL(join(deps.webDistPath!, "server", "entry-server.js")).href
      ) as Promise<SsrRenderer>;
      return rendererPromise;
    };

    app.get(/.*/, async (req, res, next) => {
      if (
        /^\/(?:api|auth|health|ready|docs)(?:\/|$)/.test(req.path) ||
        /\.[^/]+$/.test(req.path) ||
        !req.accepts("html")
      ) {
        next();
        return;
      }

      try {
        const token = readCookie(req, SESSION_COOKIE);
        const session = token ? await deps.sessionService.validate(token) : null;
        const user = session
          ? {
              id: session.user.id,
              githubId: session.user.githubId.toString(),
              username: session.user.username,
              avatarUrl: session.user.avatarUrl,
            }
          : null;
        let repositories:
          | Array<{
              githubRepoId: string;
              fullName: string;
              defaultBranch: string;
              selected: boolean;
            }>
          | undefined;
        if (
          session &&
          /^\/(?:|home|contact|repositories|release|history|manage-history|drafts|archived)\/?$/.test(
            req.path,
          )
        ) {
          try {
            repositories = (await deps.repositoryService.list(session.user, undefined)).map(
              (item) => ({
                githubRepoId: item.githubRepoId.toString(),
                fullName: item.fullName,
                defaultBranch: item.defaultBranch,
                selected: item.selected,
              }),
            );
          } catch {
            // The workspace shell still renders; the browser retries through the API.
          }
        }
        let release: unknown;
        let releaseError: string | null | undefined;
        const releaseMatch = req.path.match(/^\/releases\/([^/]+)\/?$/);
        if (session && releaseMatch && deps.releaseService) {
          try {
            const releaseRecord = await deps.releaseService.get(
              session.user,
              decodeURIComponent(releaseMatch[1]!),
            );
            release = toReleaseResponse(releaseRecord);
          } catch {
            releaseError = "This release could not be found or is no longer available.";
          }
        }
        const rawError = typeof req.query.error === "string" ? req.query.error : null;
        const signInError = rawError && /^[a-z_]{1,64}$/.test(rawError) ? rawError : null;
        const rendered = (await getRenderer()).render(
          req.originalUrl,
          user,
          signInError,
          repositories,
          release,
          releaseError,
        );
        const template = await readFile(join(deps.webDistPath!, "index.html"), "utf8");
        const serialized = JSON.stringify(rendered.initialData)
          .replace(/</g, "\\u003c")
          .replace(/>/g, "\\u003e")
          .replace(/&/g, "\\u0026")
          .replace(/\u2028/g, "\\u2028")
          .replace(/\u2029/g, "\\u2029");
        const document = template
          .replace('<div id="root"></div>', '<div id="root">' + rendered.html + "</div>")
          .replace(
            "</body>",
            '<script id="__SHIPSAFE_DATA__" type="application/json">' +
              serialized +
              "</script></body>",
          );

        const knownRoute =
          /^(?:\/|\/home|\/contact|\/privacy|\/repositories|\/release|\/history|\/manage-history|\/drafts|\/archived|\/sign-in|\/releases\/[^/]+)\/?$/.test(
            req.path,
          );
        res.status(knownRoute ? 200 : 404);
        res.set({
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
        });
        res.send(document);
      } catch (error) {
        next(error);
      }
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
