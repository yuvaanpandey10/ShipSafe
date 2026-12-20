import { Octokit } from "@octokit/rest";
import { z } from "zod";
import { GitHubReadCache, githubTokenFingerprint } from "./github-read-cache.js";
import type { GitHubUser } from "./oauth-client.js";
import { githubRepositorySchema } from "./repository-schema.js";
import { githubUserSchema } from "./user-schema.js";

const TIMEOUT_MS = 10_000;
const REPOSITORIES_PER_PAGE = 100;
const MAX_REPOSITORY_PAGES = 3;
const MAX_COMMIT_PAGES = 10;

const repositoryCache = new GitHubReadCache<readonly GitHubRepository[]>();

const githubBranchSchema = z.object({
  commit: z.object({
    sha: z.string().regex(/^[0-9a-f]{40}$/i),
  }),
});

const githubCheckRunsSchema = z.object({
  check_runs: z.array(
    z.object({
      status: z.enum(["queued", "in_progress", "completed", "waiting", "requested", "pending"]),
      conclusion: z.string().nullable(),
    }),
  ),
});

const githubCombinedStatusSchema = z.object({
  state: z.enum(["pending", "success", "failure", "error"]),
  statuses: z.array(
    z.object({
      state: z.enum(["pending", "success", "failure", "error"]),
    }),
  ),
});

const githubReleaseSchema = z.object({
  tag_name: z.string().min(1),
});
const githubReleaseDetailsSchema = z.object({
  id: z.number().int().positive(),
  tag_name: z.string().min(1),
  name: z.string().nullable(),
  body: z.string().nullable(),
  draft: z.boolean(),
  prerelease: z.boolean(),
});
const githubGitRefSchema = z.object({
  object: z.object({
    sha: z.string().regex(/^[0-9a-f]{40}$/i),
    type: z.string(),
  }),
});
const githubTagObjectSchema = z.object({
  object: z.object({
    sha: z.string().regex(/^[0-9a-f]{40}$/i),
    type: z.string(),
  }),
});

const githubComparisonSchema = z.object({
  total_commits: z.number().int().nonnegative().safe(),
});

export interface GitHubRateLimitInfo {
  readonly resetAt: Date | null;
  readonly retryAfterSeconds: number | null;
}

export type GitHubApiErrorCode =
  "token_revoked" | "rate_limited" | "permission_denied" | "github_unavailable";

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
  readonly canPush: boolean;
}

export interface GitHubCommitCi {
  readonly checkRuns: readonly {
    readonly status: "queued" | "in_progress" | "completed" | "waiting" | "requested" | "pending";
    readonly conclusion: string | null;
  }[];
  readonly commitStatuses: readonly {
    readonly state: "pending" | "success" | "failure" | "error";
  }[];
}

export interface GitHubCommitHistoryItem {
  readonly sha: string;
  readonly message: string;
  readonly authorName: string | null;
  readonly authoredAt: string | null;
  readonly htmlUrl: string;
}
export interface GitHubCommitHistory {
  readonly commits: readonly GitHubCommitHistoryItem[];
  readonly totalCommits: number;
  readonly truncated: boolean;
}
const githubHistoryCommitSchema = z.object({
  sha: z.string().regex(/^[0-9a-f]{40}$/i),
  html_url: z.string().url(),
  commit: z.object({
    message: z.string(),
    author: z.object({ name: z.string().nullable(), date: z.string().nullable() }).nullable(),
  }),
});
export interface GitHubReleaseSnapshot {
  readonly id: number;
  readonly tagName: string;
  readonly name: string;
  readonly body: string;
  readonly draft: boolean;
  readonly prerelease: boolean;
}

export interface GitHubClient {
  getAuthenticatedUser(): Promise<GitHubUser>;
  listRepositories(): Promise<GitHubRepository[]>;
  getBranchHead(owner: string, repo: string, branch: string): Promise<string>;
  getCommitCi(owner: string, repo: string, commitSha: string): Promise<GitHubCommitCi>;
  getLatestReleaseTag(owner: string, repo: string): Promise<string | null>;
  releaseTagExists(owner: string, repo: string, tag: string): Promise<boolean>;
  getTagCommit(owner: string, repo: string, tag: string): Promise<string | null>;
  createAnnotatedTag(
    owner: string,
    repo: string,
    tag: string,
    message: string,
    targetCommitSha: string,
  ): Promise<void>;
  getReleaseByTag(owner: string, repo: string, tag: string): Promise<GitHubReleaseSnapshot | null>;
  createRelease(
    owner: string,
    repo: string,
    input: { readonly tag: string; readonly name: string; readonly body: string },
  ): Promise<GitHubReleaseSnapshot>;
  compareCommitCount(owner: string, repo: string, base: string, head: string): Promise<number>;
  getCommitHistory(
    owner: string,
    repo: string,
    branch: string,
    sinceTag: string | null,
  ): Promise<GitHubCommitHistory>;
}

export interface GitHubClientOptions {
  readonly accessToken: string;
  readonly fetch?: typeof fetch;
}

function readStatus(error: unknown): number | undefined {
  if (typeof error === "object" && error !== null && "status" in error) {
    return typeof error.status === "number" ? error.status : undefined;
  }
  return undefined;
}

function readHttpResponseStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("response" in error)) {
    return undefined;
  }

  const response = error.response;
  if (typeof response !== "object" || response === null || !("status" in response)) {
    return undefined;
  }

  return typeof response.status === "number" ? response.status : undefined;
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

  const rateLimit = readRateLimitInfo(error);
  const hasRetryAfter = rateLimit !== null && rateLimit.retryAfterSeconds !== null;
  if (
    status === 429 ||
    (status === 403 && (readRateLimitRemaining(error) === "0" || hasRetryAfter))
  ) {
    return new GitHubApiError("rate_limited", rateLimit);
  }

  if (status === 403) {
    return new GitHubApiError("permission_denied");
  }

  return new GitHubApiError("github_unavailable");
}

export function invalidateGitHubReadCache(accessToken: string): void {
  repositoryCache.delete(`repositories:${githubTokenFingerprint(accessToken)}`);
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
        fetchFn(input, {
          ...init,
          signal: AbortSignal.timeout(TIMEOUT_MS),
        }),
    },
  });

  async function call<T>(operation: () => Promise<T>): Promise<T> {
    const retryDelays = [250, 750, 1_500] as const;

    for (let attempt = 0; ; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        const status = readStatus(error);
        const retryable =
          !(error instanceof GitHubApiError) && (status === undefined || status >= 500);

        if (retryable && attempt < retryDelays.length) {
          await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]));
          continue;
        }

        throw toGitHubApiError(error);
      }
    }
  }

  async function callWithNotFound<T>(operation: () => Promise<T>, notFoundValue: T): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (readStatus(error) === 404) {
        return notFoundValue;
      }
      throw toGitHubApiError(error);
    }
  }

  async function readTagCommit(owner: string, repo: string, tag: string): Promise<string | null> {
    return callWithNotFound(async () => {
      const { data: refData } = await octokit.rest.git.getRef({
        owner,
        repo,
        ref: `tags/${tag}`,
      });
      const parsedRef = githubGitRefSchema.safeParse(refData);
      if (!parsedRef.success) throw new GitHubApiError("github_unavailable");

      if (parsedRef.data.object.type === "commit") return parsedRef.data.object.sha;
      if (parsedRef.data.object.type !== "tag") throw new GitHubApiError("github_unavailable");

      const { data: tagData } = await octokit.rest.git.getTag({
        owner,
        repo,
        tag_sha: parsedRef.data.object.sha,
      });
      const parsedTag = githubTagObjectSchema.safeParse(tagData);
      if (!parsedTag.success || parsedTag.data.object.type !== "commit") {
        throw new GitHubApiError("github_unavailable");
      }
      return parsedTag.data.object.sha;
    }, null);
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

    getBranchHead(owner, repo, branch) {
      return call(async () => {
        const { data } = await octokit.rest.repos.getBranch({
          owner,
          repo,
          branch,
        });

        const parsed = githubBranchSchema.safeParse(data);

        if (!parsed.success) {
          throw new GitHubApiError("github_unavailable");
        }

        return parsed.data.commit.sha;
      });
    },

    getCommitCi(owner, repo, commitSha) {
      return call(async () => {
        const [checksResponse, statusResponse] = await Promise.all([
          octokit.rest.checks.listForRef({
            owner,
            repo,
            ref: commitSha,
            per_page: 100,
          }),
          octokit.rest.repos.getCombinedStatusForRef({
            owner,
            repo,
            ref: commitSha,
          }),
        ]);

        const parsedChecks = githubCheckRunsSchema.safeParse(checksResponse.data);
        const parsedStatus = githubCombinedStatusSchema.safeParse(statusResponse.data);

        if (!parsedChecks.success || !parsedStatus.success) {
          throw new GitHubApiError("github_unavailable");
        }

        return {
          checkRuns: parsedChecks.data.check_runs,
          commitStatuses: parsedStatus.data.statuses.map(({ state }) => ({ state })),
        };
      });
    },

    getLatestReleaseTag(owner, repo) {
      return callWithNotFound(async () => {
        const { data } = await octokit.rest.repos.getLatestRelease({
          owner,
          repo,
        });

        const parsed = githubReleaseSchema.safeParse(data);

        if (!parsed.success) {
          throw new GitHubApiError("github_unavailable");
        }

        return parsed.data.tag_name;
      }, null);
    },

    releaseTagExists(owner, repo, tag) {
      return callWithNotFound(async () => {
        await octokit.rest.git.getRef({
          owner,
          repo,
          ref: `tags/${tag}`,
        });

        return true;
      }, false);
    },

    getTagCommit(owner, repo, tag) {
      return readTagCommit(owner, repo, tag);
    },

    async createAnnotatedTag(owner, repo, tag, message, targetCommitSha) {
      const existing = await readTagCommit(owner, repo, tag);
      if (existing !== null) {
        if (existing.toLowerCase() !== targetCommitSha.toLowerCase()) {
          throw new GitHubApiError("github_unavailable");
        }
        return;
      }

      return call(async () => {
        const { data: tagObject } = await octokit.rest.git.createTag({
          owner,
          repo,
          tag,
          message,
          object: targetCommitSha,
          type: "commit",
        });

        try {
          await octokit.rest.git.createRef({
            owner,
            repo,
            ref: `refs/tags/${tag}`,
            sha: tagObject.sha,
          });
        } catch (error) {
          // A concurrent publisher may have created the ref after our initial read.
          const raced = await readTagCommit(owner, repo, tag);
          if (raced?.toLowerCase() === targetCommitSha.toLowerCase()) return;
          throw error;
        }
      });
    },

    getReleaseByTag(owner, repo, tag) {
      return callWithNotFound(async () => {
        const { data } = await octokit.rest.repos.getReleaseByTag({ owner, repo, tag });
        const parsed = githubReleaseDetailsSchema.safeParse(data);
        if (!parsed.success) throw new GitHubApiError("github_unavailable");
        return {
          id: parsed.data.id,
          tagName: parsed.data.tag_name,
          name: parsed.data.name ?? "",
          body: parsed.data.body ?? "",
          draft: parsed.data.draft,
          prerelease: parsed.data.prerelease,
        };
      }, null);
    },

    createRelease(owner, repo, input) {
      return call(async () => {
        const { data } = await octokit.rest.repos.createRelease({
          owner,
          repo,
          tag_name: input.tag,
          name: input.name,
          body: input.body,
          draft: false,
          prerelease: false,
        });
        const parsed = githubReleaseDetailsSchema.safeParse(data);
        if (!parsed.success) throw new GitHubApiError("github_unavailable");
        return {
          id: parsed.data.id,
          tagName: parsed.data.tag_name,
          name: parsed.data.name ?? "",
          body: parsed.data.body ?? "",
          draft: parsed.data.draft,
          prerelease: parsed.data.prerelease,
        };
      });
    },

    getCommitHistory(owner, repo, branch, sinceTag) {
      return call(async () => {
        const commits: GitHubCommitHistoryItem[] = [];
        let totalCommits = 0;
        for (let page = 1; page <= MAX_COMMIT_PAGES; page += 1) {
          let raw: unknown[];
          if (sinceTag === null) {
            try {
              const response = await octokit.rest.repos.listCommits({
                owner,
                repo,
                sha: branch,
                per_page: 100,
                page,
              });
              raw = response.data;
            } catch (error) {
              console.error("GitHub commit history request failed:", {
                operation: "list_commits",
                page,
                failureKind:
                  readHttpResponseStatus(error) === undefined ? "network_or_timeout" : "http_error",
                upstreamStatus: readHttpResponseStatus(error) ?? null,
              });
              throw error;
            }
            if (page === 1) totalCommits = raw.length;
          } else {
            try {
              const response = await octokit.rest.repos.compareCommitsWithBasehead({
                owner,
                repo,
                basehead: `${sinceTag}...${branch}`,
                per_page: 100,
                page,
              });
              raw = response.data.commits;
              totalCommits = response.data.total_commits;
            } catch (error) {
              console.error("GitHub commit history request failed:", {
                operation: "compare_commits",
                page,
                failureKind:
                  readHttpResponseStatus(error) === undefined ? "network_or_timeout" : "http_error",
                upstreamStatus: readHttpResponseStatus(error) ?? null,
              });
              throw error;
            }
          }
          const parsed = z.array(githubHistoryCommitSchema).safeParse(raw);
          if (!parsed.success) {
            console.error("GitHub commit history response rejected:", {
              operation: sinceTag === null ? "list_commits" : "compare_commits",
              page,
              failureKind: "response_schema_mismatch",
              issuePaths: parsed.error.issues.map((issue) => issue.path.join(".")).slice(0, 20),
            });
            throw new GitHubApiError("github_unavailable");
          }
          for (const item of parsed.data)
            commits.push({
              sha: item.sha,
              message: item.commit.message,
              authorName: item.commit.author?.name ?? null,
              authoredAt: item.commit.author?.date ?? null,
              htmlUrl: item.html_url,
            });
          if (raw.length < 100) {
            if (sinceTag === null) totalCommits = commits.length;
            break;
          }
          if (page === MAX_COMMIT_PAGES && sinceTag === null) totalCommits = commits.length + 1;
        }
        commits.sort(
          (a, b) =>
            (a.authoredAt ?? "").localeCompare(b.authoredAt ?? "") || a.sha.localeCompare(b.sha),
        );
        return { commits, totalCommits, truncated: totalCommits > commits.length };
      });
    },

    compareCommitCount(owner, repo, base, head) {
      return call(async () => {
        const { data } = await octokit.rest.repos.compareCommits({
          owner,
          repo,
          base,
          head,
        });

        const parsed = githubComparisonSchema.safeParse(data);

        if (!parsed.success) {
          throw new GitHubApiError("github_unavailable");
        }

        return parsed.data.total_commits;
      });
    },
  };
}
