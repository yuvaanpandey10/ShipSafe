import type { RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { sendError } from "./http-errors.js";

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
