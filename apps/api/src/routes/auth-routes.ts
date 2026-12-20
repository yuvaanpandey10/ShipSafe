import { Router, type Response } from "express";
import { z } from "zod";
import {
  AuthFlowError,
  type AuthFlowErrorCode,
  type AuthService,
} from "../services/auth-service.js";
import type { SessionService } from "../services/session-service.js";
import {
  SESSION_COOKIE,
  STATE_COOKIE,
  readCookie,
  sessionCookieOptions,
  stateCookieOptions,
} from "./cookies.js";
import { createCsrfOriginGuard } from "./csrf-origin.js";

const STATE_COOKIE_MAX_AGE_MS = 10 * 60 * 1000;

/** The only error codes the browser is ever told about. */
type RedirectErrorCode = AuthFlowErrorCode | "access_denied" | "invalid_request" | "server_error";

const callbackQuery = z.object({
  code: z.string().min(1).max(512).optional(),
  state: z.string().min(1).max(512).optional(),
  error: z.string().max(100).optional(),
});

export interface AuthRouterDeps {
  readonly authService: AuthService;
  readonly sessionService: SessionService;
  readonly webBaseUrl: string;
  readonly secureCookies: boolean;
}

export function createAuthRouter(deps: AuthRouterDeps): Router {
  const router = Router();

  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  function redirectWithError(res: Response, code: RedirectErrorCode): void {
    const url = new URL("/sign-in", deps.webBaseUrl);
    url.searchParams.set("error", code);
    res.redirect(url.toString());
  }

  router.get("/github", (_req, res) => {
    const { state, authorizeUrl } = deps.authService.startLogin();
    res.cookie(STATE_COOKIE, state, {
      ...stateCookieOptions(deps.secureCookies),
      maxAge: STATE_COOKIE_MAX_AGE_MS,
    });
    res.redirect(authorizeUrl.toString());
  });

  router.get("/github/callback", async (req, res) => {
    const expectedState = readCookie(req, STATE_COOKIE);
    // The state is single-use: clear it whatever happens next.
    res.clearCookie(STATE_COOKIE, stateCookieOptions(deps.secureCookies));

    const query = callbackQuery.safeParse(req.query);
    if (!query.success) {
      redirectWithError(res, "invalid_request");
      return;
    }
    const { code, state, error } = query.data;
    if (error !== undefined) {
      redirectWithError(res, error === "access_denied" ? "access_denied" : "github_unavailable");
      return;
    }
    if (code === undefined || state === undefined) {
      redirectWithError(res, "invalid_request");
      return;
    }

    try {
      const session = await deps.authService.completeLogin({ code, state, expectedState });
      res.cookie(SESSION_COOKIE, session.token, {
        ...sessionCookieOptions(deps.secureCookies),
        expires: session.expiresAt,
      });
      res.redirect(new URL("/", deps.webBaseUrl).toString());
    } catch (caught) {
      if (caught instanceof AuthFlowError) {
        redirectWithError(res, caught.code);
        return;
      }
      // Log only the error class: messages from other layers could contain sensitive details.
      console.error(`Sign-in failed: ${caught instanceof Error ? caught.name : "unknown error"}`);
      redirectWithError(res, "server_error");
    }
  });

  // POST, so a link on another site cannot log someone out.
  router.post("/logout", createCsrfOriginGuard(deps.webBaseUrl), async (req, res) => {
    const token = readCookie(req, SESSION_COOKIE);
    if (token !== undefined) {
      await deps.sessionService.destroy(token);
    }
    res.clearCookie(SESSION_COOKIE, sessionCookieOptions(deps.secureCookies));
    res.status(204).end();
  });

  return router;
}
