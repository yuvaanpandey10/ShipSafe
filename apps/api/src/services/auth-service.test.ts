import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { UpsertUserInput, UserRepository } from "../data/user-repository.js";
import { GitHubOAuthError, type GitHubOAuthClient } from "../integrations/github/oauth-client.js";
import { TokenCipher } from "../security/token-cipher.js";
import { AuthFlowError, createAuthService } from "./auth-service.js";
import type { SessionService } from "./session-service.js";

const TOKEN = "fake-access-token-abc";
const PROFILE = { githubId: 12345n, username: "octocat", avatarUrl: "https://example.test/a.png" };
const SESSION = { token: "raw-session-token", expiresAt: new Date("2026-02-01T00:00:00.000Z") };

function setup() {
  const cipher = new TokenCipher(randomBytes(32));
  const exchange = vi.fn<GitHubOAuthClient["exchangeCodeForToken"]>(() => Promise.resolve(TOKEN));
  const fetchUser = vi.fn<GitHubOAuthClient["fetchAuthenticatedUser"]>(() =>
    Promise.resolve(PROFILE),
  );
  const oauth: GitHubOAuthClient = {
    buildAuthorizeUrl: (state) => `https://github.test/authorize?state=${state}`,
    exchangeCodeForToken: exchange,
    fetchAuthenticatedUser: fetchUser,
  };
  const upserts: UpsertUserInput[] = [];
  const users: UserRepository = {
    upsertFromGitHub(input) {
      upserts.push(input);
      return Promise.resolve({
        id: "user-1",
        githubId: input.githubId,
        username: input.username,
        avatarUrl: input.avatarUrl,
      });
    },
  };
  const create = vi.fn<SessionService["create"]>(() => Promise.resolve(SESSION));
  const sessions: SessionService = {
    create,
    validate: () => Promise.reject(new Error("unused")),
    destroy: () => Promise.reject(new Error("unused")),
    purgeExpired: () => Promise.reject(new Error("unused")),
  };
  const service = createAuthService({ oauth, cipher, users, sessions });
  return { service, cipher, exchange, fetchUser, upserts, create };
}

describe("startLogin", () => {
  it("returns a fresh state and an authorize URL that carries it", () => {
    const { service } = setup();
    const a = service.startLogin();
    const b = service.startLogin();
    expect(a.state).not.toBe(b.state);
    expect(a.authorizeUrl).toContain(a.state);
  });
});

describe("completeLogin", () => {
  it("encrypts the token for this user, saves the user and creates a session", async () => {
    const { service, cipher, upserts, create } = setup();
    const session = await service.completeLogin({
      code: "code-1",
      state: "state-1",
      expectedState: "state-1",
    });
    expect(session).toEqual(SESSION);
    expect(create).toHaveBeenCalledWith("user-1");
    expect(upserts).toHaveLength(1);
    const saved = upserts[0];
    expect(saved?.githubId).toBe(12345n);
    expect(saved?.encryptedToken).not.toContain(TOKEN);
    expect(cipher.decrypt(saved?.encryptedToken ?? "", "user:12345")).toBe(TOKEN);
    expect(() => cipher.decrypt(saved?.encryptedToken ?? "", "user:999")).toThrow();
  });

  it.each([
    ["missing cookie", undefined],
    ["different state", "other-state"],
    ["empty cookie", ""],
  ])("rejects an invalid state (%s) without contacting GitHub", async (_name, expectedState) => {
    const { service, exchange, fetchUser, create } = setup();
    await expect(
      service.completeLogin({ code: "code-1", state: "state-1", expectedState }),
    ).rejects.toMatchObject({ code: "invalid_state" });
    expect(exchange).not.toHaveBeenCalled();
    expect(fetchUser).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("maps a bad verification code to bad_code", async () => {
    const { service, exchange, create } = setup();
    exchange.mockRejectedValueOnce(new GitHubOAuthError("bad_verification_code"));
    await expect(
      service.completeLogin({ code: "c", state: "s", expectedState: "s" }),
    ).rejects.toMatchObject({ code: "bad_code" });
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    "network_error",
    "token_exchange_failed",
    "token_rejected",
    "user_fetch_failed",
  ] as const)("maps GitHub failure %s to github_unavailable", async (code) => {
    const { service, exchange, create } = setup();
    exchange.mockRejectedValueOnce(new GitHubOAuthError(code));
    await expect(
      service.completeLogin({ code: "c", state: "s", expectedState: "s" }),
    ).rejects.toBeInstanceOf(AuthFlowError);
    expect(create).not.toHaveBeenCalled();
  });

  it("lets unexpected errors through instead of hiding them as sign-in errors", async () => {
    const { service, fetchUser } = setup();
    fetchUser.mockRejectedValueOnce(new Error("boom"));
    const result = service.completeLogin({ code: "c", state: "s", expectedState: "s" });
    await expect(result).rejects.toThrow("boom");
    await expect(result).rejects.not.toBeInstanceOf(AuthFlowError);
  });
});
