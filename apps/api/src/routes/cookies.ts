import { parseCookie } from "cookie";
import type { CookieOptions, Request } from "express";

export const SESSION_COOKIE = "shipsafe_session";
export const STATE_COOKIE = "shipsafe_oauth_state";

/** Returns the cookie value, or undefined when it is missing or empty. */
export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (header === undefined) {
    return undefined;
  }
  const value = parseCookie(header)[name];
  return value === undefined || value === "" ? undefined : value;
}

// SameSite=Lax, not Strict: Strict would drop the cookie on the redirect back from github.com.
function baseOptions(secure: boolean): CookieOptions {
  return { httpOnly: true, secure, sameSite: "lax" };
}

/** The OAuth state cookie is only needed by the callback under /auth. */
export function stateCookieOptions(secure: boolean): CookieOptions {
  return { ...baseOptions(secure), path: "/auth" };
}

export function sessionCookieOptions(secure: boolean): CookieOptions {
  return { ...baseOptions(secure), path: "/" };
}
