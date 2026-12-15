import { Octokit } from "@octokit/rest";
import type { GitHubUser } from "./oauth-client.js";
import { githubUserSchema } from "./user-schema.js";

const TIMEOUT_MS = 10_000;

export type GitHubApiErrorCode = "token_revoked" | "rate_limited" | "github_unavailable";

/**
 * Every failure of a GitHub API call. The message holds only the code: never
 * the access token or anything GitHub sent back.
 */
export class GitHubApiError extends Error {
  readonly code: GitHubApiErrorCode;

  constructor(code: GitHubApiErrorCode) {
    super(`GitHub API failed: ${code}`);
    this.name = "GitHubApiError";
    this.code = code;
  }
}

export interface GitHubClient {
  /** Throws GitHubApiError code "token_revoked" when GitHub answers 401. */
  getAuthenticatedUser(): Promise<GitHubUser>;
}

export interface GitHubClientOptions {
  readonly accessToken: string;
  /** Injectable for tests. Defaults to the global fetch. */
  readonly fetch?: typeof fetch;
}

function readStatus(error: unknown): number | undefined {
  if (typeof error === "object" && error !== null && "status" in error) {
    return typeof error.status === "number" ? error.status : undefined;
  }
  return undefined;
}

function readRateLimitRemaining(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("response" in error)) {
    return undefined;
  }
  const response = error.response;
  if (typeof response !== "object" || response === null || !("headers" in response)) {
    return undefined;
  }
  const headers = response.headers;
  if (typeof headers !== "object" || headers === null || !("x-ratelimit-remaining" in headers)) {
    return undefined;
  }
  const value = headers["x-ratelimit-remaining"];
  return typeof value === "string" ? value : undefined;
}

function toGitHubApiError(error: unknown): GitHubApiError {
  if (error instanceof GitHubApiError) {
    return error;
  }
  const status = readStatus(error);
  if (status === 401) {
    return new GitHubApiError("token_revoked");
  }
  if (status === 429 || (status === 403 && readRateLimitRemaining(error) === "0")) {
    return new GitHubApiError("rate_limited");
  }
  return new GitHubApiError("github_unavailable");
}

/** The only place in ShipSafe that talks to Octokit. */
export function createGitHubClient(options: GitHubClientOptions): GitHubClient {
  const fetchFn = options.fetch ?? fetch;
  const octokit = new Octokit({
    auth: options.accessToken,
    userAgent: "ShipSafe",
    request: {
      fetch: (input: string | URL | Request, init?: RequestInit) =>
        fetchFn(input, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }),
    },
  });

  async function call<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw toGitHubApiError(error);
    }
  }

  return {
    getAuthenticatedUser() {
      return call(async () => {
        const { data } = await octokit.rest.users.getAuthenticated();
        const parsed = githubUserSchema.safeParse(data);
        if (!parsed.success) {
          throw new GitHubApiError("github_unavailable");
        }
        return {
          githubId: BigInt(parsed.data.id),
          username: parsed.data.login,
          avatarUrl: parsed.data.avatar_url,
        };
      });
    },
  };
}
