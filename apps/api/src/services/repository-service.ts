import type { SelectionRepository } from "../data/selection-repository.js";
import type { TokenRepository } from "../data/token-repository.js";
import type { UserProfile } from "../data/user-repository.js";
import { filterRepositories } from "../domain/repository-filter.js";
import type { GitHubClient, GitHubRepository } from "../integrations/github/github-client.js";
import { TokenDecryptionError, type TokenCipher } from "../security/token-cipher.js";
import { tokenContext } from "./auth-service.js";

/** Re-exported so routes can map GitHub failures without importing from integrations. */
export { GitHubApiError } from "../integrations/github/github-client.js";

export type RepositoryServiceErrorCode = "sign_in_required" | "repository_not_found";

/** A user-facing failure. The message holds only the code. GitHub failures are not wrapped. */
export class RepositoryServiceError extends Error {
  readonly code: RepositoryServiceErrorCode;

  constructor(code: RepositoryServiceErrorCode) {
    super(`Repository request failed: ${code}`);
    this.name = "RepositoryServiceError";
    this.code = code;
  }
}

export interface RepositoryListItem {
  readonly githubRepoId: bigint;
  readonly fullName: string;
  readonly defaultBranch: string;
  readonly selected: boolean;
}

export interface RepositoryService {
  /** Repositories the user can release from, optionally filtered by name. Throws GitHubApiError. */
  list(user: UserProfile, query: string | undefined): Promise<RepositoryListItem[]>;
  /**
   * Saves the selection. Name and default branch come from GitHub, never from the caller.
   * Only repositories in the user's own live list (at most 300) can be selected.
   */
  select(user: UserProfile, githubRepoId: bigint): Promise<RepositoryListItem>;
}

export interface RepositoryServiceDeps {
  readonly tokens: TokenRepository;
  readonly selections: SelectionRepository;
  readonly cipher: Pick<TokenCipher, "decrypt">;
  /** Builds a GitHub client for one request's access token. */
  readonly githubFor: (accessToken: string) => Pick<GitHubClient, "listRepositories">;
}

function toItem(repository: GitHubRepository, selected: boolean): RepositoryListItem {
  return {
    githubRepoId: repository.githubRepoId,
    fullName: repository.fullName,
    defaultBranch: repository.defaultBranch,
    selected,
  };
}

export function createRepositoryService(deps: RepositoryServiceDeps): RepositoryService {
  /** Decrypts the token for this request only. It is never stored or logged. */
  async function fetchFromGitHub(user: UserProfile): Promise<GitHubRepository[]> {
    const encrypted = await deps.tokens.findEncryptedToken(user.id);
    if (encrypted === null) {
      throw new RepositoryServiceError("sign_in_required");
    }
    let accessToken: string;
    try {
      accessToken = deps.cipher.decrypt(encrypted, tokenContext(user.githubId));
    } catch (error) {
      if (error instanceof TokenDecryptionError) {
        throw new RepositoryServiceError("sign_in_required");
      }
      throw error;
    }
    return deps.githubFor(accessToken).listRepositories();
  }

  return {
    async list(user, query) {
      const all = await fetchFromGitHub(user);
      const selectedIds = await deps.selections.listSelectedIds(user.id);
      return filterRepositories(all, query).map((repository) =>
        toItem(repository, selectedIds.has(repository.githubRepoId)),
      );
    },

    async select(user, githubRepoId) {
      const all = await fetchFromGitHub(user);
      const match = all.find((repository) => repository.githubRepoId === githubRepoId);
      // Same answer for "does not exist" and "no push access": nothing is revealed.
      if (match === undefined || !match.canPush) {
        throw new RepositoryServiceError("repository_not_found");
      }
      await deps.selections.save({
        ownerUserId: user.id,
        githubRepoId: match.githubRepoId,
        fullName: match.fullName,
        defaultBranch: match.defaultBranch,
      });
      return toItem(match, true);
    },
  };
}
