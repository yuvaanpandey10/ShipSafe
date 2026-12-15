import { Router } from "express";
import type { SessionService } from "../services/session-service.js";
import { meResponseSchema } from "./api-schemas.js";
import { getAuth, requireAuth } from "./require-auth.js";

export interface ApiRouterDeps {
  readonly sessionService: SessionService;
}

export function createApiRouter(deps: ApiRouterDeps): Router {
  const router = Router();

  // Everything under /api needs a signed-in user and is never cached.
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.use(requireAuth(deps.sessionService));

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

  return router;
}
