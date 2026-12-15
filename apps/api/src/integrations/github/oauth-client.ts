import { z } from "zod";

const AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
const TOKEN_URL = "https://github.com/login/oauth/access_token";
const USER_URL = "https://api.github.com/user";
const SCOPE = "public_repo";
const TIMEOUT_MS = 10_000;

export type GitHubOAuthErrorCode =
  | "bad_verification_code"
  | "token_exchange_failed"
  | "token_rejected"
  | "user_fetch_failed"
  | "network_error"
  | "unexpected_response";

/**
 * Every GitHub OAuth failure. The message holds only the code: never the
 * authorization code, token, client secret or response body.
 */
export class GitHubOAuthError extends Error {
  readonly code: GitHubOAuthErrorCode;

  constructor(code: GitHubOAuthErrorCode) {
    super(`GitHub OAuth failed: ${code}`);
    this.name = "GitHubOAuthError";
    this.code = code;
  }
}

export interface GitHubUser {
  readonly githubId: bigint;
  readonly username: string;
  readonly avatarUrl: string;
}

export interface GitHubOAuthClient {
  buildAuthorizeUrl(state: string): string;
  /** Trades the one-time code from the callback for an access token. */
  exchangeCodeForToken(code: string): Promise<string>;
  /** Throws code "token_rejected" when GitHub answers 401 (revoked token). */
  fetchAuthenticatedUser(accessToken: string): Promise<GitHubUser>;
}

export interface GitHubOAuthClientOptions {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly callbackUrl: string;
  /** Injectable for tests. Defaults to the global fetch. */
  readonly fetch?: typeof fetch;
}

const tokenSuccessSchema = z.object({ access_token: z.string().min(1) });
const tokenFailureSchema = z.object({ error: z.string() });
const userSchema = z.object({
  id: z.number().int().positive(),
  login: z.string().min(1),
  avatar_url: z.string().min(1),
});

export function createGitHubOAuthClient(options: GitHubOAuthClientOptions): GitHubOAuthClient {
  const fetchFn = options.fetch ?? fetch;

  async function send(url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetchFn(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new GitHubOAuthError("network_error");
    }
  }

  async function readJson(response: Response): Promise<unknown> {
    try {
      return (await response.json()) as unknown;
    } catch {
      throw new GitHubOAuthError("unexpected_response");
    }
  }

  return {
    buildAuthorizeUrl(state) {
      const url = new URL(AUTHORIZE_URL);
      url.searchParams.set("client_id", options.clientId);
      url.searchParams.set("redirect_uri", options.callbackUrl);
      url.searchParams.set("scope", SCOPE);
      url.searchParams.set("state", state);
      return url.toString();
    },

    async exchangeCodeForToken(code) {
      const response = await send(TOKEN_URL, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: options.clientId,
          client_secret: options.clientSecret,
          code,
          redirect_uri: options.callbackUrl,
        }),
      });
      if (!response.ok) {
        throw new GitHubOAuthError("token_exchange_failed");
      }
      const body = await readJson(response);
      const failure = tokenFailureSchema.safeParse(body);
      if (failure.success) {
        throw new GitHubOAuthError(
          failure.data.error === "bad_verification_code"
            ? "bad_verification_code"
            : "token_exchange_failed",
        );
      }
      const success = tokenSuccessSchema.safeParse(body);
      if (!success.success) {
        throw new GitHubOAuthError("unexpected_response");
      }
      return success.data.access_token;
    },

    async fetchAuthenticatedUser(accessToken) {
      const response = await send(USER_URL, {
        method: "GET",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${accessToken}`,
          "User-Agent": "ShipSafe",
          "X-GitHub-Api-Version": "2022-11-28",
        },
      });
      if (response.status === 401) {
        throw new GitHubOAuthError("token_rejected");
      }
      if (!response.ok) {
        throw new GitHubOAuthError("user_fetch_failed");
      }
      const parsed = userSchema.safeParse(await readJson(response));
      if (!parsed.success) {
        throw new GitHubOAuthError("unexpected_response");
      }
      return {
        githubId: BigInt(parsed.data.id),
        username: parsed.data.login,
        avatarUrl: parsed.data.avatar_url,
      };
    },
  };
}
