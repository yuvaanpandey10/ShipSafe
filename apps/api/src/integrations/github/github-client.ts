import { Octokit } from "@octokit/rest";
import { GitHubReadCache, githubTokenFingerprint } from "./github-read-cache.js";
import type { GitHubUser } from "./oauth-client.js";
import { githubRepositorySchema } from "./repository-schema.js";
import { githubUserSchema } from "./user-schema.js";

const TIMEOUT_MS = 10_000;
const REPOSITORIES_PER_PAGE = 100;
/** Hard cap: at most 300 repositories are read for one request. */
const MAX_REPOSITORY_PAGES = 3;
const repositoryCache = new GitHubReadCache<readonly GitHubRepository[]>();

/** Invalidate one identity's cached repository list before a fresh re-check. */
export function invalidateGitHubReadCache(accessToken: string): void {
  repositoryCache.delete(`repositories:${githubTokenFingerprint(accessToken)}`);
}

export type GitHubApiErrorCode = "token_revoked" | "rate_limited" | "github_unavailable";

/**
 * Every failure of a GitHub API call. The message holds only the code: never
 * the access token or anything GitHub sent back.
 */
export interface GitHubRateLimitInfo {
  readonly resetAt: Date | null;
  readonly retryAfterSeconds: number | null;
}

/**
 * Every failure of a GitHub API call. Messages never contain tokens or
 * untrusted GitHub response text.
 */
export class GitHubApiError extends Error {
  readonly code: GitHubApiErrorCode;
  readonly rateLimit: GitHubRateLimitInfo | null;

  constructor(code: GitHubApiErrorCode, rateLimit: GitHubRateLimitInfo | null = null) {
    super(`GitHub API failed: ${code}`);
    this.name = "GitHubApiError";
    this.code = code;
    this.rateLimit = rateLimit;
  }
}

export interface GitHubRepository {
  readonly githubRepoId: bigint;
  readonly fullName: string;
  readonly defaultBranch: string;
  /** True when the user may push (push, maintain or admin). Releasing needs this. */
  readonly canPush: boolean;
}

export interface GitHubClient {
  /** Throws GitHubApiError code "token_revoked" when GitHub answers 401. */
  getAuthenticatedUser(): Promise<GitHubUser>;
  /** The user's repositories, at most 300 (3 pages of 100). Throws GitHubApiError. */
  listRepositories(): Promise<GitHubRepository[]>;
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

function readRateLimitInfo(error: unknown): GitHubRateLimitInfo | null {
  if (typeof error !== "object" || error === null || !("response" in error)) {
    return null;
  }

  const response = error.response;
  if (typeof response !== "object" || response === null || !("headers" in response)) {
    return null;
  }

  const headers = response.headers;
  if (typeof headers !== "object" || headers === null) {
    return null;
  }

  const values = headers as Record<string, unknown>;
  const resetValue = values["x-ratelimit-reset"];
  const retryValue = values["retry-after"];

  const resetSeconds =
    typeof resetValue === "string" || typeof resetValue === "number"
      ? Number(resetValue)
      : Number.NaN;

  const retrySeconds =
    typeof retryValue === "string" || typeof retryValue === "number"
      ? Number(retryValue)
      : Number.NaN;

  const resetAt =
    Number.isFinite(resetSeconds) && resetSeconds > 0 ? new Date(resetSeconds * 1000) : null;

  const retryAfterSeconds =
    Number.isFinite(retrySeconds) && retrySeconds >= 0 ? retrySeconds : null;

  if (resetAt === null && retryAfterSeconds === null) {
    return null;
  }

  return { resetAt, retryAfterSeconds };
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
    return new GitHubApiError("rate_limited", readRateLimitInfo(error));
  }

  return new GitHubApiError("github_unavailable");
}

/** The only place in ShipSafe that talks to Octokit. */
export function createGitHubClient(options: GitHubClientOptions): GitHubClient {
  const repositoryCacheKey = `repositories:${githubTokenFingerprint(options.accessToken)}`;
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

    listRepositories() {
      const cached = repositoryCache.get(repositoryCacheKey);
      if (cached !== undefined) {
        return Promise.resolve(cached.map((repository) => ({ ...repository })));
      }

      return call(async () => {
        const repositories: GitHubRepository[] = [];
        let pages = 0;
        const iterator = octokit.paginate.iterator(octokit.rest.repos.listForAuthenticatedUser, {
          per_page: REPOSITORIES_PER_PAGE,
          sort: "full_name",
        });
        for await (const response of iterator) {
          for (const item of response.data) {
            const parsed = githubRepositorySchema.safeParse(item);
            if (!parsed.success) {
              throw new GitHubApiError("github_unavailable");
            }
            const permissions = parsed.data.permissions;
            repositories.push({
              githubRepoId: BigInt(parsed.data.id),
              fullName: parsed.data.full_name,
              defaultBranch: parsed.data.default_branch,
              canPush:
                permissions?.push === true ||
                permissions?.maintain === true ||
                permissions?.admin === true,
            });
          }
          pages += 1;
          if (pages >= MAX_REPOSITORY_PAGES) {
            break;
          }
        }
        repositoryCache.set(
          repositoryCacheKey,
          repositories.map((repository) => ({ ...repository })),
        );
        return repositories;
      });
    },
  };
}
