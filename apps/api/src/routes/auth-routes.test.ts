import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { AuthFlowError, type AuthService } from "../services/auth-service.js";
import type { SessionService } from "../services/session-service.js";

const WEB = "http://localhost:5173";
const EXPIRES = new Date("2026-02-01T00:00:00.000Z");

let server: Server | undefined;

afterEach(async () => {
  vi.restoreAllMocks();
  const running = server;
  server = undefined;
  if (running) {
    running.closeAllConnections();
    await new Promise<void>((resolve) => running.close(() => resolve()));
  }
});

async function start(
  options: { secure?: boolean; completeLogin?: AuthService["completeLogin"] } = {},
) {
  const completeLogin = vi.fn<AuthService["completeLogin"]>(
    options.completeLogin ??
      (() => Promise.resolve({ token: "raw-session-token", expiresAt: EXPIRES })),
  );
  const authService: AuthService = {
    startLogin: () => ({
      state: "state-abc",
      authorizeUrl: "https://github.com/login/oauth/authorize?state=state-abc",
    }),
    completeLogin,
  };
  const destroy = vi.fn<SessionService["destroy"]>(() => Promise.resolve());
  const sessionService: SessionService = {
    create: () => Promise.reject(new Error("unused")),
    validate: () => Promise.reject(new Error("unused")),
    destroy,
    purgeExpired: () => Promise.reject(new Error("unused")),
  };
  const app = createApp({
    authService,
    sessionService,
    repositoryService: {
      list: () => Promise.reject(new Error("unused")),
      select: () => Promise.reject(new Error("unused")),
    },
    webBaseUrl: WEB,
    secureCookies: options.secure ?? false,
  });
  const listening = app.listen(0, "127.0.0.1");
  server = listening;
  await new Promise<void>((resolve) => listening.once("listening", () => resolve()));
  const { port } = listening.address() as AddressInfo;
  return { baseUrl: `http://127.0.0.1:${port}`, completeLogin, destroy };
}

function request(baseUrl: string, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${baseUrl}${path}`, { redirect: "manual", ...init });
}

function cookieLine(res: Response, name: string): string {
  const line = res.headers.getSetCookie().find((entry) => entry.startsWith(`${name}=`));
  if (line === undefined) {
    throw new Error(`No Set-Cookie for ${name}`);
  }
  return line;
}

function hasCookie(res: Response, name: string): boolean {
  return res.headers.getSetCookie().some((entry) => entry.startsWith(`${name}=`));
}

describe("GET /auth/github", () => {
  it("sets a short-lived HTTP-only state cookie and redirects to GitHub", async () => {
    const { baseUrl } = await start();
    const res = await request(baseUrl, "/auth/github");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(
      "https://github.com/login/oauth/authorize?state=state-abc",
    );
    expect(res.headers.get("cache-control")).toBe("no-store");
    const line = cookieLine(res, "shipsafe_oauth_state");
    expect(line).toContain("shipsafe_oauth_state=state-abc");
    expect(line).toContain("HttpOnly");
    expect(line).toContain("SameSite=Lax");
    expect(line).toContain("Path=/auth");
    expect(line).toContain("Max-Age=600");
    expect(line).not.toContain("Secure");
  });

  it("marks cookies Secure when configured (production)", async () => {
    const { baseUrl } = await start({ secure: true });
    const res = await request(baseUrl, "/auth/github");
    expect(cookieLine(res, "shipsafe_oauth_state")).toContain("Secure");
  });
});

describe("GET /auth/github/callback", () => {
  it("creates the session cookie, clears the state cookie and redirects to the web app", async () => {
    const { baseUrl, completeLogin } = await start();
    const res = await request(baseUrl, "/auth/github/callback?code=abc&state=state-abc", {
      headers: { Cookie: "shipsafe_oauth_state=state-abc" },
    });
    expect(completeLogin).toHaveBeenCalledWith({
      code: "abc",
      state: "state-abc",
      expectedState: "state-abc",
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`${WEB}/`);
    const session = cookieLine(res, "shipsafe_session");
    expect(session).toContain("shipsafe_session=raw-session-token");
    expect(session).toContain("HttpOnly");
    expect(session).toContain("SameSite=Lax");
    expect(session).toMatch(/Path=\/(;|$)/);
    expect(session).toContain(`Expires=${EXPIRES.toUTCString()}`);
    const cleared = cookieLine(res, "shipsafe_oauth_state");
    expect(cleared).toContain("shipsafe_oauth_state=;");
    expect(cleared).toContain("1970");
  });

  it("redirects with access_denied when the user cancels on GitHub", async () => {
    const { baseUrl, completeLogin } = await start();
    const res = await request(
      baseUrl,
      "/auth/github/callback?error=access_denied&state=state-abc",
      {
        headers: { Cookie: "shipsafe_oauth_state=state-abc" },
      },
    );
    expect(res.headers.get("location")).toBe(`${WEB}/sign-in?error=access_denied`);
    expect(completeLogin).not.toHaveBeenCalled();
    expect(hasCookie(res, "shipsafe_session")).toBe(false);
    expect(cookieLine(res, "shipsafe_oauth_state")).toContain("1970");
  });

  it("maps any other GitHub error to github_unavailable without echoing it", async () => {
    const { baseUrl } = await start();
    const res = await request(baseUrl, "/auth/github/callback?error=%3Cscript%3E");
    expect(res.headers.get("location")).toBe(`${WEB}/sign-in?error=github_unavailable`);
  });

  it.each([
    ["no parameters", ""],
    ["no state", "?code=abc"],
    ["no code", "?state=state-abc"],
    ["repeated parameters", "?code=a&code=b&state=s"],
  ])("redirects with invalid_request (%s)", async (_name, query) => {
    const { baseUrl, completeLogin } = await start();
    const res = await request(baseUrl, `/auth/github/callback${query}`);
    expect(res.headers.get("location")).toBe(`${WEB}/sign-in?error=invalid_request`);
    expect(completeLogin).not.toHaveBeenCalled();
    expect(hasCookie(res, "shipsafe_session")).toBe(false);
  });

  it("redirects with the service error code and sets no session (forged state)", async () => {
    const { baseUrl, completeLogin } = await start({
      completeLogin: () => Promise.reject(new AuthFlowError("invalid_state")),
    });
    const res = await request(baseUrl, "/auth/github/callback?code=abc&state=forged");
    expect(completeLogin).toHaveBeenCalledWith({
      code: "abc",
      state: "forged",
      expectedState: undefined,
    });
    expect(res.headers.get("location")).toBe(`${WEB}/sign-in?error=invalid_state`);
    expect(hasCookie(res, "shipsafe_session")).toBe(false);
  });

  it("answers server_error for unexpected failures and logs only the error class", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { baseUrl } = await start({
      completeLogin: () => Promise.reject(new Error("db password=hunter2 exploded")),
    });
    const res = await request(baseUrl, "/auth/github/callback?code=abc&state=s", {
      headers: { Cookie: "shipsafe_oauth_state=s" },
    });
    expect(res.headers.get("location")).toBe(`${WEB}/sign-in?error=server_error`);
    expect(hasCookie(res, "shipsafe_session")).toBe(false);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("hunter2");
  });
});

describe("POST /auth/logout", () => {
  it("destroys the session and clears the cookie", async () => {
    const { baseUrl, destroy } = await start();
    const res = await request(baseUrl, "/auth/logout", {
      method: "POST",
      headers: { Cookie: "shipsafe_session=raw-session-token", Origin: WEB },
    });
    expect(res.status).toBe(204);
    expect(destroy).toHaveBeenCalledWith("raw-session-token");
    const cleared = cookieLine(res, "shipsafe_session");
    expect(cleared).toContain("shipsafe_session=;");
    expect(cleared).toContain("1970");
  });


  it("rejects a cross-origin logout without destroying the session", async () => {
    const { baseUrl, destroy } = await start();
    const res = await request(baseUrl, "/auth/logout", {
      method: "POST",
      headers: {
        Cookie: "shipsafe_session=raw-session-token",
        Origin: "https://attacker.example",
      },
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: { code: "csrf_origin_rejected", message: expect.any(String) },
    });
    expect(destroy).not.toHaveBeenCalled();
  });

  it("rejects a cookie-authenticated logout when Origin and Referer are missing", async () => {
    const { baseUrl, destroy } = await start();
    const res = await request(baseUrl, "/auth/logout", {
      method: "POST",
      headers: { Cookie: "shipsafe_session=raw-session-token" },
    });
    expect(res.status).toBe(403);
    expect(destroy).not.toHaveBeenCalled();
  });

  it("accepts a same-origin Referer when Origin is absent", async () => {
    const { baseUrl, destroy } = await start();
    const res = await request(baseUrl, "/auth/logout", {
      method: "POST",
      headers: {
        Cookie: "shipsafe_session=raw-session-token",
        Referer: `${WEB}/settings`,
      },
    });
    expect(res.status).toBe(204);
    expect(destroy).toHaveBeenCalledWith("raw-session-token");
  });

  it("still answers 204 when nobody is signed in", async () => {
    const { baseUrl, destroy } = await start();
    const res = await request(baseUrl, "/auth/logout", { method: "POST" });
    expect(res.status).toBe(204);
    expect(destroy).not.toHaveBeenCalled();
  });

  it("does not accept GET", async () => {
    const { baseUrl, destroy } = await start();
    const res = await request(baseUrl, "/auth/logout");
    expect(res.status).toBe(404);
    expect(destroy).not.toHaveBeenCalled();
  });
});
