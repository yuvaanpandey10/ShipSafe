import type { RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { sendError } from "./http-errors.js";
import { getAuth } from "./require-auth.js";

export interface RateLimitOptions {
  readonly windowMs: number;
  readonly limit: number;
}

const DEFAULTS: RateLimitOptions = { windowMs: 15 * 60 * 1000, limit: 60 };

/** Per-IP limit for the /auth routes. In-memory store: fine for one instance. */
export function createAuthRateLimiter(options: RateLimitOptions = DEFAULTS): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (_req, res) => {
      sendError(res, 429, "rate_limited", "Too many requests. Try again later.");
    },
  });
}


const API_DEFAULTS: RateLimitOptions = { windowMs: 15 * 60 * 1000, limit: 60 };

/**
 * Per-authenticated-user limit for expensive GitHub-backed API operations.
 * This uses the process-local default store and therefore supports one API instance only.
 * Mount it after requireAuth so the key comes from the validated server-side session.
 */
export function createAuthenticatedApiRateLimiter(
  options: RateLimitOptions = API_DEFAULTS,
): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    keyGenerator: (_req, res) => getAuth(res).user.id,
    handler: (_req, res) => {
      sendError(res, 429, "rate_limited", "Too many requests. Try again later.");
    },
  });
}
