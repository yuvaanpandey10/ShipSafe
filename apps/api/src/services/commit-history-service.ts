import type { SelectionRepository } from "../data/selection-repository.js";
import type { TokenRepository } from "../data/token-repository.js";
import type { UserProfile } from "../data/user-repository.js";
import type { GitHubClient } from "../integrations/github/github-client.js";
import { parseConventionalCommit } from "../domain/conventional-commit.js";
import { TokenDecryptionError, type TokenCipher } from "../security/token-cipher.js";
import { tokenContext } from "./auth-service.js";

export type CommitHistoryGitHubOperation =
  | "repository_access"
  | "latest_release"
  | "branch_head"
  | "commit_history";

export class CommitHistoryGitHubError extends Error {
  constructor(
    readonly operation: CommitHistoryGitHubOperation,
    cause: unknown,
  ) {
    super(`Commit history GitHub operation failed: ${operation}`, { cause });
    this.name = "CommitHistoryGitHubError";
  }
}

async function readGitHub<T>(
  operation: CommitHistoryGitHubOperation,
  request: () => Promise<T>,
): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw new CommitHistoryGitHubError(operation, error);
  }
}

export class CommitHistoryServiceError extends Error {
  constructor(readonly code: "sign_in_required" | "repository_not_selected") {
    super(`Commit history request failed: ${code}`);
    this.name = "CommitHistoryServiceError";
  }
}
type Client = Pick<
  GitHubClient,
  "listRepositories" | "getLatestReleaseTag" | "getCommitHistory" | "getBranchHead"
>;
export interface CommitHistoryResult {
  repository: { githubRepoId: string; fullName: string; defaultBranch: string };
  latestReleaseTag: string | null;
  /** Exact current default-branch head, independent of author timestamps in commit history. */
  latestCommitSha: string;
  commits: Array<{
    sha: string;
    message: string;
    authorName: string | null;
    authoredAt: string | null;
    url: string;
    header: string;
    compliance: "conventional" | "non_conventional";
    parseStatus: "valid" | "malformed" | "non_conventional";
    type: string | null;
    scope: string | null;
    description: string | null;
    isBreaking: boolean;
    breakingChangeDescriptions: readonly string[];
    reason: string | null;
  }>;
  summary: {
    total: number;
    conventional: number;
    nonConventional: number;
    compliancePercent: number;
    breaking: number;
  };
  truncated: boolean;
  totalAvailable: number;
}
export interface CommitHistoryService {
  analyze(user: UserProfile, githubRepoId: bigint): Promise<CommitHistoryResult>;
}
export function createCommitHistoryService(deps: {
  tokens: TokenRepository;
  selections: SelectionRepository;
  cipher: Pick<TokenCipher, "decrypt">;
  githubFor: (accessToken: string) => Client;
}): CommitHistoryService {
  return {
    async analyze(user, githubRepoId) {
      const encrypted = await deps.tokens.findEncryptedToken(user.id);
      if (encrypted === null) throw new CommitHistoryServiceError("sign_in_required");
      let token: string;
      try {
        token = deps.cipher.decrypt(encrypted, tokenContext(user.githubId));
      } catch (error) {
        if (error instanceof TokenDecryptionError)
          throw new CommitHistoryServiceError("sign_in_required");
        throw error;
      }
      if (!(await deps.selections.listSelectedIds(user.id)).has(githubRepoId))
        throw new CommitHistoryServiceError("repository_not_selected");
      const github = deps.githubFor(token);
      const repositories = await readGitHub("repository_access", () => github.listRepositories());
      const repository = repositories.find(
        (item) => item.githubRepoId === githubRepoId && item.canPush,
      );
      if (!repository) throw new CommitHistoryServiceError("repository_not_selected");
      const [owner, name] = repository.fullName.split("/");
      if (!owner || !name) throw new CommitHistoryServiceError("repository_not_selected");
      const [tag, latestCommitSha] = await Promise.all([
        readGitHub("latest_release", () => github.getLatestReleaseTag(owner, name)),
        readGitHub("branch_head", () =>
          github.getBranchHead(owner, name, repository.defaultBranch),
        ),
      ]);
      const history = await readGitHub("commit_history", () =>
        github.getCommitHistory(owner, name, repository.defaultBranch, tag),
      );
      const commits = history.commits.map((commit) => {
        const parsed = parseConventionalCommit(commit.message);
        return {
          sha: commit.sha,
          message: commit.message,
          authorName: commit.authorName,
          authoredAt: commit.authoredAt,
          url: commit.htmlUrl,
          header: parsed.header,
          compliance: parsed.compliance,
          parseStatus: parsed.parseStatus,
          type: parsed.type,
          scope: parsed.scope,
          description: parsed.description,
          isBreaking: parsed.isBreaking,
          breakingChangeDescriptions: parsed.breakingChangeDescriptions,
          reason: parsed.reason,
        };
      });
      const conventional = commits.filter((item) => item.compliance === "conventional").length;
      return {
        repository: {
          githubRepoId: githubRepoId.toString(),
          fullName: repository.fullName,
          defaultBranch: repository.defaultBranch,
        },
        latestReleaseTag: tag,
        latestCommitSha,
        commits,
        summary: {
          total: commits.length,
          conventional,
          nonConventional: commits.length - conventional,
          compliancePercent: commits.length ? Math.round((conventional / commits.length) * 100) : 0,
          breaking: commits.filter((item) => item.isBreaking).length,
        },
        truncated: history.truncated,
        totalAvailable: history.totalCommits,
      };
    },
  };
}
