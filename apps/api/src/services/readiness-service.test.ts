import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { SelectionRepository } from "../data/selection-repository.js";
import type { TokenRepository } from "../data/token-repository.js";
import type { UserProfile } from "../data/user-repository.js";
import type { GitHubClient, GitHubRepository } from "../integrations/github/github-client.js";
import { TokenCipher } from "../security/token-cipher.js";
import { tokenContext } from "./auth-service.js";
import {
  ReadinessGitHubError,
  ReadinessServiceError,
  createReadinessService,
  type ReadinessInput,
} from "./readiness-service.js";

const TOKEN = "gho_readiness_service_test_token";
const cipher = new TokenCipher(randomBytes(32));
const REPOSITORY_ID = 1296269n;
const HEAD_SHA = "a".repeat(40);
const RELEASE_SHA = HEAD_SHA;

const user: UserProfile = {
  id: "user-1",
  githubId: 583231n,
  username: "octocat",
  avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
};

const input: ReadinessInput = {
  releaseBranch: "main",
  releaseCommitSha: RELEASE_SHA,
  proposedTag: "v2.0.0",
};

const repository: GitHubRepository = {
  githubRepoId: REPOSITORY_ID,
  fullName: "octocat/hello-world",
  defaultBranch: "main",
  canPush: true,
};

const successfulCi = {
  checkRuns: [{ status: "completed" as const, conclusion: "success" }],
  commitStatuses: [{ state: "success" as const }],
};

type GitHubOverrides = Partial<
  Pick<
    GitHubClient,
    | "listRepositories"
    | "getBranchHead"
    | "getCommitCi"
    | "getLatestReleaseTag"
    | "releaseTagExists"
    | "compareCommitCount"
    | "getCommitHistory"
  >
>;

interface SetupOptions {
  readonly encryptedToken?: string | null;
  readonly selectedIds?: bigint[];
  readonly repositories?: GitHubRepository[];
  readonly github?: GitHubOverrides;
}

function setup(options: SetupOptions = {}) {
  const encryptedToken =
    options.encryptedToken === undefined
      ? cipher.encrypt(TOKEN, tokenContext(user.githubId))
      : options.encryptedToken;

  const invalidations: string[] = [];
  const calls: string[] = [];

  const tokens: TokenRepository = {
    findEncryptedToken: () => Promise.resolve(encryptedToken),
  };

  const selections: SelectionRepository = {
    listSelectedIds: () => Promise.resolve(new Set(options.selectedIds ?? [REPOSITORY_ID])),
    save: () => Promise.resolve(),
  };

  const defaults: GitHubOverrides = {
    listRepositories: () => {
      calls.push("listRepositories");
      return Promise.resolve(options.repositories ?? [repository]);
    },
    getBranchHead: (owner, repo, branch) => {
      calls.push(`getBranchHead:${owner}/${repo}:${branch}`);
      return Promise.resolve(HEAD_SHA);
    },
    getCommitCi: (owner, repo, sha) => {
      calls.push(`getCommitCi:${owner}/${repo}:${sha}`);
      return Promise.resolve(successfulCi);
    },
    getLatestReleaseTag: () => {
      calls.push("getLatestReleaseTag");
      return Promise.resolve("v1.0.0");
    },
    releaseTagExists: (_owner, _repo, tag) => {
      calls.push(`releaseTagExists:${tag}`);
      return Promise.resolve(false);
    },
    compareCommitCount: (_owner, _repo, base, head) => {
      calls.push(`compareCommitCount:${base}:${head}`);
      return Promise.resolve(3);
    },
    getCommitHistory: (_owner, _repo, branch, sinceTag) => {
      calls.push(`getCommitHistory:${branch}:${String(sinceTag)}`);
      return Promise.resolve({
        commits: [
          {
            sha: RELEASE_SHA,
            message: "feat: initial release",
            authorName: "Octocat",
            authoredAt: "2026-12-17T00:00:00.000Z",
            htmlUrl: "https://github.com/octocat/hello-world/commit/" + RELEASE_SHA,
          },
        ],
        totalCommits: 1,
        truncated: false,
      });
    },
  };

  const github = { ...defaults, ...options.github };

  const service = createReadinessService({
    tokens,
    selections,
    cipher,
    githubFor: () => github as GitHubClient,
    invalidateGitHubCache: (token) => invalidations.push(token),
  });

  return { service, invalidations, calls };
}

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }

  throw new Error("Expected the operation to fail");
}

describe("readiness service", () => {
  it("orchestrates all five existing evaluators using live GitHub snapshots", async () => {
    const { service, calls, invalidations } = setup();

    const result = await service.get(user, REPOSITORY_ID, input);

    expect(result.repository).toEqual({
      githubRepoId: REPOSITORY_ID,
      fullName: "octocat/hello-world",
      defaultBranch: "main",
    });

    expect(result.checks.map((check) => [check.id, check.status])).toEqual([
      ["ci-status", "pass"],
      ["release-branch", "pass"],
      ["latest-release-commit", "pass"],
      ["release-tag-conflict", "pass"],
      ["changes-since-release", "pass"],
    ]);

    expect(result.summary).toEqual({
      canPublish: true,
      blockingFailures: [],
      acknowledgmentRequiredWarnings: [],
      requiresAcknowledgment: false,
    });

    expect(calls).toContain(`getCommitCi:octocat/hello-world:${RELEASE_SHA}`);
    expect(calls).toContain("compareCommitCount:v1.0.0:main");
    expect(invalidations).toEqual([]);
  });

  it("returns an acknowledgment-required warning when no CI results exist", async () => {
    const { service } = setup({
      github: {
        getCommitCi: () =>
          Promise.resolve({
            checkRuns: [],
            commitStatuses: [],
          }),
      },
    });

    const result = await service.get(user, REPOSITORY_ID, input);

    expect(result.checks[0]).toMatchObject({
      id: "ci-status",
      status: "warn",
      severity: "warning",
      acknowledgmentRequired: true,
    });
    expect(result.summary).toMatchObject({
      canPublish: true,
      requiresAcknowledgment: true,
      acknowledgmentRequiredWarnings: ["ci-status"],
    });
  });

  it("blocks publishing when CI is still running", async () => {
    const { service } = setup({
      github: {
        getCommitCi: () =>
          Promise.resolve({
            checkRuns: [{ status: "in_progress", conclusion: null }],
            commitStatuses: [],
          }),
      },
    });

    const result = await service.get(user, REPOSITORY_ID, input);

    expect(result.checks[0]).toMatchObject({
      id: "ci-status",
      status: "fail",
      severity: "blocking",
    });
    expect(result.summary.canPublish).toBe(false);
    expect(result.summary.blockingFailures).toContain("ci-status");
  });

  it("blocks publishing when CI fails", async () => {
    const { service } = setup({
      github: {
        getCommitCi: () =>
          Promise.resolve({
            checkRuns: [{ status: "completed", conclusion: "failure" }],
            commitStatuses: [],
          }),
      },
    });

    const result = await service.get(user, REPOSITORY_ID, input);

    expect(result.checks[0]).toMatchObject({
      id: "ci-status",
      status: "fail",
    });
    expect(result.summary.canPublish).toBe(false);
  });

  it("fails the latest-commit check when the release commit is stale", async () => {
    const { service } = setup({
      github: {
        getBranchHead: () => Promise.resolve("f".repeat(40)),
      },
    });

    const result = await service.get(user, REPOSITORY_ID, input);

    expect(result.checks).toContainEqual(
      expect.objectContaining({
        id: "latest-release-commit",
        status: "fail",
      }),
    );
    expect(result.summary.blockingFailures).toContain("latest-release-commit");
  });

  it("fails the release-branch check when the requested branch is not the default", async () => {
    const { service } = setup();

    const result = await service.get(user, REPOSITORY_ID, {
      ...input,
      releaseBranch: "develop",
    });

    expect(result.checks).toContainEqual(
      expect.objectContaining({
        id: "release-branch",
        status: "fail",
      }),
    );
    expect(result.summary.canPublish).toBe(false);
  });

  it("fails when the proposed tag already exists", async () => {
    const { service } = setup({
      github: {
        releaseTagExists: () => Promise.resolve(true),
      },
    });

    const result = await service.get(user, REPOSITORY_ID, input);

    expect(result.checks).toContainEqual(
      expect.objectContaining({
        id: "release-tag-conflict",
        status: "fail",
      }),
    );
    expect(result.summary.blockingFailures).toContain("release-tag-conflict");
  });

  it("uses real default-branch history as the baseline for a first release", async () => {
    const { service, calls } = setup({
      github: {
        getLatestReleaseTag: () => Promise.resolve(null),
      },
    });

    const result = await service.get(user, REPOSITORY_ID, input);

    expect(result.checks).toContainEqual(
      expect.objectContaining({
        id: "changes-since-release",
        status: "pass",
        message: "At least one commit exists on the default branch for the first release.",
      }),
    );
    expect(calls).toContain("getCommitHistory:main:null");
    expect(calls.some((call) => call.startsWith("compareCommitCount:"))).toBe(false);
    expect(result.summary.blockingFailures).not.toContain("changes-since-release");
  });

  it("blocks a first release when the default branch has no commits", async () => {
    const { service } = setup({
      github: {
        getLatestReleaseTag: () => Promise.resolve(null),
        getCommitHistory: () => Promise.resolve({ commits: [], totalCommits: 0, truncated: false }),
      },
    });

    const result = await service.get(user, REPOSITORY_ID, input);

    expect(result.checks).toContainEqual(
      expect.objectContaining({
        id: "changes-since-release",
        status: "fail",
        message:
          "The default branch has no commits. Add at least one commit before the first release.",
      }),
    );
    expect(result.summary.blockingFailures).toContain("changes-since-release");
  });

  it("does not check a repository that the user has not selected", async () => {
    const { service, calls } = setup({ selectedIds: [] });

    const error = await failureOf(service.get(user, REPOSITORY_ID, input));

    expect(error).toBeInstanceOf(ReadinessServiceError);
    expect(error).toMatchObject({ code: "repository_not_selected" });
    expect(calls).toEqual([]);
  });

  it("does not check a repository without live push access", async () => {
    const { service, calls } = setup({
      repositories: [{ ...repository, canPush: false }],
    });

    const error = await failureOf(service.get(user, REPOSITORY_ID, input));

    expect(error).toMatchObject({ code: "repository_not_selected" });
    expect(calls).toEqual(["listRepositories"]);
  });

  it("requires a usable encrypted GitHub token", async () => {
    const { service } = setup({ encryptedToken: null });

    const error = await failureOf(service.get(user, REPOSITORY_ID, input));

    expect(error).toMatchObject({ code: "sign_in_required" });
  });

  it("rejects a token encrypted for a different user", async () => {
    const { service } = setup({
      encryptedToken: cipher.encrypt(TOKEN, "user:999"),
    });

    const error = await failureOf(service.get(user, REPOSITORY_ID, input));

    expect(error).toMatchObject({ code: "sign_in_required" });
  });

  it("invalidates the cache before fetching repositories during re-check", async () => {
    const order: string[] = [];
    const { service } = setup({
      github: {
        listRepositories: () => {
          order.push("list");
          return Promise.resolve([repository]);
        },
      },
    });

    const serviceWithOrder = createReadinessService({
      tokens: {
        findEncryptedToken: () =>
          Promise.resolve(cipher.encrypt(TOKEN, tokenContext(user.githubId))),
      },
      selections: {
        listSelectedIds: () => Promise.resolve(new Set([REPOSITORY_ID])),
        save: () => Promise.resolve(),
      },
      cipher,
      githubFor: () => ({
        listRepositories: () => {
          order.push("list");
          return Promise.resolve([repository]);
        },
        getBranchHead: () => Promise.resolve(HEAD_SHA),
        getCommitCi: () => Promise.resolve(successfulCi),
        getLatestReleaseTag: () => Promise.resolve("v1.0.0"),
        releaseTagExists: () => Promise.resolve(false),
        compareCommitCount: () => Promise.resolve(3),
        getCommitHistory: () =>
          Promise.resolve({
            commits: [
              {
                sha: RELEASE_SHA,
                message: "feat: initial release",
                authorName: "Octocat",
                authoredAt: null,
                htmlUrl: "https://github.com/octocat/hello-world/commit/" + RELEASE_SHA,
              },
            ],
            totalCommits: 1,
            truncated: false,
          }),
      }),
      invalidateGitHubCache: (token) => {
        expect(token).toBe(TOKEN);
        order.push("invalidate");
      },
    });

    await serviceWithOrder.recheck(user, REPOSITORY_ID, input);

    expect(order).toEqual(["invalidate", "list"]);
    expect(service).toBeDefined();
  });

  it("propagates GitHub failures rather than returning false passes", async () => {
    const githubError = new Error("upstream details must not become a readiness result");
    const { service } = setup({
      github: {
        getBranchHead: () => Promise.reject(githubError),
      },
    });

    const error = await failureOf(service.get(user, REPOSITORY_ID, input));

    expect(error).toBeInstanceOf(ReadinessGitHubError);
    expect(error).toMatchObject({
      name: "ReadinessGitHubError",
      operation: "branch_head",
    });
    expect((error as Error).message).not.toContain("upstream details");
    expect((error as Error & { cause?: unknown }).cause).toBe(githubError);
  });
});
