import type { RequestHandler, Response } from "express";
import type { AuthenticatedSession, SessionService } from "../services/session-service.js";
import { SESSION_COOKIE, readCookie } from "./cookies.js";
import { sendError } from "./http-errors.js";

const AUTH_KEY = "auth";

function reject(res: Response): void {
  sendError(res, 401, "unauthenticated", "Sign in required.");
}

/** Protects a route: 401 unless the session cookie belongs to a valid session. */
export function requireAuth(sessions: SessionService): RequestHandler {
  return (req, res, next) => {
    const token = readCookie(req, SESSION_COOKIE);
    if (token === undefined) {
      reject(res);
      return;
    }
    // A rejected promise (for example the database is down) goes to the error handler.
    sessions.validate(token).then((session) => {
      if (session === null) {
        reject(res);
        return;
      }
      res.locals[AUTH_KEY] = session;
      next();
    }, next);
  };
}

/** The authenticated session. Only call this in handlers behind requireAuth. */
export function getAuth(res: Response): AuthenticatedSession {
  const value: unknown = res.locals[AUTH_KEY];
  if (value === undefined) {
    throw new Error("getAuth called without requireAuth");
  }
  return value as AuthenticatedSession;
}
