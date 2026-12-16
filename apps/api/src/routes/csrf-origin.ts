import type { RequestHandler } from "express";
import { sendError } from "./http-errors.js";
import { SESSION_COOKIE, readCookie } from "./cookies.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function matchesOrigin(value: string, expectedOrigin: string, isReferer: boolean): boolean {
  try {
    const url = new URL(value);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      url.username !== "" ||
      url.password !== ""
    ) {
      return false;
    }

    // Origin is a serialized origin, not an arbitrary URL. Referer may include a path/query.
    if (!isReferer && url.origin !== value) {
      return false;
    }
    return url.origin === expectedOrigin;
  } catch {
    return false;
  }
}

/**
 * Reject cross-site state changes made with the ShipSafe session cookie.
 * Origin takes precedence; Referer is used only when Origin is absent.
 */
export function createCsrfOriginGuard(webBaseUrl: string): RequestHandler {
  const expectedOrigin = new URL(webBaseUrl).origin;

  return (req, res, next) => {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    // Requests without a session cookie cannot exercise a cookie-authenticated action.
    if (readCookie(req, SESSION_COOKIE) === undefined) {
      next();
      return;
    }

    const origin = req.get("Origin");
    const referer = req.get("Referer");
    const allowed =
      origin !== undefined
        ? origin !== "null" && matchesOrigin(origin, expectedOrigin, false)
        : referer !== undefined && matchesOrigin(referer, expectedOrigin, true);

    if (!allowed) {
      sendError(res, 403, "csrf_origin_rejected", "Request origin could not be verified.");
      return;
    }

    next();
  };
}
