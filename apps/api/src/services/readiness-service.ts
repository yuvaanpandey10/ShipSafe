import type { SelectionRepository } from "../data/selection-repository.js";
import type { TokenRepository } from "../data/token-repository.js";
import type { UserProfile } from "../data/user-repository.js";
import { evaluateChangesSinceRelease } from "../domain/changes-since-release-check.js";
import { evaluateCiStatus } from "../domain/ci-status-check.js";
import { evaluateLatestReleaseCommit } from "../domain/latest-release-commit-check.js";
import type { ReadinessCheckResult } from "../domain/readiness-check.js";
import { evaluateReleaseBranch } from "../domain/release-branch-check.js";
import { evaluateReleaseTag } from "../domain/release-tag-check.js";
import type { GitHubClient } from "../integrations/github/github-client.js";
import { TokenDecryptionError, type TokenCipher } from "../security/token-cipher.js";
import { tokenContext } from "./auth-service.js";

export type ReadinessServiceErrorCode = "sign_in_required" | "repository_not_selected";

export type ReadinessGitHubOperation =
  | "repository_access"
  | "branch_head"
  | "commit_ci"
  | "latest_release"
  | "tag_lookup"
  | "release_comparison"
  | "commit_history";

/** Safe stage identifier for diagnosing a failed live readiness request. */
export class ReadinessGitHubError extends Error {
  readonly operation: ReadinessGitHubOperation;

  constructor(operation: ReadinessGitHubOperation, cause: unknown) {
    super(`Readiness GitHub operation failed: ${operation}`, { cause });
    this.name = "ReadinessGitHubError";
    this.operation = operation;
  }
}

async function readGitHub<T>(
  operation: ReadinessGitHubOperation,
  request: () => Promise<T>,
): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw new ReadinessGitHubError(operation, error);
  }
}

export class ReadinessServiceError extends Error {
  readonly code: ReadinessServiceErrorCode;

  constructor(code: ReadinessServiceErrorCode) {
    super(`Readiness request failed: ${code}`);
    this.name = "ReadinessServiceError";
    this.code = code;
  }
}

export interface ReadinessInput {
  readonly releaseBranch: string;
  readonly releaseCommitSha: string;
  readonly proposedTag: string;
  /** Internal publish-recovery flag; never accepted by the public readiness routes. */
  readonly allowExistingTag?: boolean;
}

export interface ReadinessRepository {
  readonly githubRepoId: bigint;
  readonly fullName: string;
  readonly defaultBranch: string;
}

export interface ReadinessSummary {
  /** False when at least one blocking check fails. */
  readonly canPublish: boolean;
  readonly blockingFailures: readonly string[];
  readonly acknowledgmentRequiredWarnings: readonly string[];
  readonly requiresAcknowledgment: boolean;
}

export interface ReadinessResult {
  readonly repository: ReadinessRepository;
  readonly checks: readonly ReadinessCheckResult[];
  readonly summary: ReadinessSummary;
}

type ReadinessGitHubClient = Pick<
  GitHubClient,
  | "listRepositories"
  | "getBranchHead"
  | "getCommitCi"
  | "getLatestReleaseTag"
  | "releaseTagExists"
  | "compareCommitCount"
  | "getCommitHistory"
>;

export interface ReadinessService {
  get(user: UserProfile, githubRepoId: bigint, input: ReadinessInput): Promise<ReadinessResult>;

  recheck(user: UserProfile, githubRepoId: bigint, input: ReadinessInput): Promise<ReadinessResult>;
}

export interface ReadinessServiceDeps {
  readonly tokens: TokenRepository;
  readonly selections: SelectionRepository;
  readonly cipher: Pick<TokenCipher, "decrypt">;
  readonly githubFor: (accessToken: string) => ReadinessGitHubClient;
  readonly invalidateGitHubCache: (accessToken: string) => void;
}

function splitRepositoryName(fullName: string): { owner: string; repo: string } {
  const separator = fullName.indexOf("/");

  if (separator <= 0 || separator === fullName.length - 1) {
    throw new ReadinessServiceError("repository_not_selected");
  }

  return {
    owner: fullName.slice(0, separator),
    repo: fullName.slice(separator + 1),
  };
}

function summarize(checks: readonly ReadinessCheckResult[]): ReadinessSummary {
  const blockingFailures = checks
    .filter((check) => check.status === "fail" && check.severity === "blocking")
    .map((check) => check.id);

  const acknowledgmentRequiredWarnings = checks
    .filter((check) => check.status === "warn" && check.acknowledgmentRequired)
    .map((check) => check.id);

  return {
    canPublish: blockingFailures.length === 0,
    blockingFailures,
    acknowledgmentRequiredWarnings,
    requiresAcknowledgment: acknowledgmentRequiredWarnings.length > 0,
  };
}

export function createReadinessService(deps: ReadinessServiceDeps): ReadinessService {
  async function run(
    user: UserProfile,
    githubRepoId: bigint,
    input: ReadinessInput,
    refresh: boolean,
  ): Promise<ReadinessResult> {
    const encryptedToken = await deps.tokens.findEncryptedToken(user.id);

    if (encryptedToken === null) {
      throw new ReadinessServiceError("sign_in_required");
    }

    let accessToken: string;

    try {
      accessToken = deps.cipher.decrypt(encryptedToken, tokenContext(user.githubId));
    } catch (error) {
      if (error instanceof TokenDecryptionError) {
        throw new ReadinessServiceError("sign_in_required");
      }

      throw error;
    }

    const selectedIds = await deps.selections.listSelectedIds(user.id);

    if (!selectedIds.has(githubRepoId)) {
      throw new ReadinessServiceError("repository_not_selected");
    }

    // Re-check explicitly bypasses the identity-scoped repository cache.
    if (refresh) {
      deps.invalidateGitHubCache(accessToken);
    }

    const github = deps.githubFor(accessToken);
    const repositories = await readGitHub("repository_access", () => github.listRepositories());
    const repository = repositories.find(
      (candidate) => candidate.githubRepoId === githubRepoId && candidate.canPush,
    );

    if (repository === undefined) {
      throw new ReadinessServiceError("repository_not_selected");
    }

    const { owner, repo } = splitRepositoryName(repository.fullName);

    // All GitHub reads here are read-only. CI is always requested for the exact
    // release commit supplied by the caller, never for an inferred commit.
    const [defaultBranchHeadSha, ciSnapshot, previousReleaseTag, tagExists] = await Promise.all([
      readGitHub("branch_head", () =>
        github.getBranchHead(owner, repo, repository.defaultBranch),
      ),
      readGitHub("commit_ci", () => github.getCommitCi(owner, repo, input.releaseCommitSha)),
      readGitHub("latest_release", () => github.getLatestReleaseTag(owner, repo)),
      readGitHub("tag_lookup", () => github.releaseTagExists(owner, repo, input.proposedTag)),
    ]);

    // For a first release, verify that the default branch has real commit history.
    // Later releases continue to compare against the latest published release tag.
    const commitsSincePreviousRelease =
      previousReleaseTag === null
        ? (
            await readGitHub("commit_history", () =>
              github.getCommitHistory(owner, repo, repository.defaultBranch, null),
            )
          ).commits.length
        : await readGitHub("release_comparison", () =>
            github.compareCommitCount(owner, repo, previousReleaseTag, repository.defaultBranch),
          );

    const checks: ReadinessCheckResult[] = [
      evaluateCiStatus(ciSnapshot),
      evaluateReleaseBranch({
        releaseBranch: input.releaseBranch,
        defaultBranch: repository.defaultBranch,
      }),
      evaluateLatestReleaseCommit({
        releaseCommitSha: input.releaseCommitSha,
        defaultBranchHeadSha,
      }),
      evaluateReleaseTag({
        proposedTag: input.proposedTag,
        tagExists: tagExists === null ? null : tagExists && input.allowExistingTag !== true,
      }),
      evaluateChangesSinceRelease({
        commitsSincePreviousRelease,
        firstRelease: previousReleaseTag === null,
      }),
    ];

    return {
      repository: {
        githubRepoId: repository.githubRepoId,
        fullName: repository.fullName,
        defaultBranch: repository.defaultBranch,
      },
      checks,
      summary: summarize(checks),
    };
  }

  return {
    get(user, githubRepoId, input) {
      return run(user, githubRepoId, input, false);
    },

    recheck(user, githubRepoId, input) {
      return run(user, githubRepoId, input, true);
    },
  };
}
