import type { SelectionRepository } from "../data/selection-repository.js";
import type { TokenRepository } from "../data/token-repository.js";
import type { UserProfile } from "../data/user-repository.js";
import type { ReleaseRecord } from "../data/release-repository.js";
import { InvalidReleaseTransitionError } from "../domain/release-lifecycle.js";
import type { GitHubClient } from "../integrations/github/github-client.js";
import { TokenDecryptionError, type TokenCipher } from "../security/token-cipher.js";
import { ReadinessServiceError, type ReadinessService } from "./readiness-service.js";
import { ReleaseServiceError, type ReleaseService } from "./release-service.js";
import { tokenContext } from "./auth-service.js";

export type PublishReleaseErrorCode =
  | "confirmation_required"
  | "release_not_found"
  | "sign_in_required"
  | "repository_not_selected"
  | "readiness_blocked"
  | "acknowledgment_required"
  | "branch_moved"
  | "tag_conflict"
  | "tag_missing"
  | "release_conflict"
  | "invalid_release_state"
  | "invalid_target_commit"
  | "transition_conflict";

export class PublishReleaseServiceError extends Error {
  readonly code: PublishReleaseErrorCode;
  readonly details: readonly string[];

  constructor(code: PublishReleaseErrorCode, details: readonly string[] = []) {
    super(`Publish request failed: ${code}`);
    this.name = "PublishReleaseServiceError";
    this.code = code;
    this.details = details;
  }
}

export interface PublishReleaseConfirmation {
  readonly confirmed: boolean;
  readonly acknowledgedWarningIds: readonly string[];
}

export interface PublishReleaseService {
  publish(
    user: UserProfile,
    releaseId: string,
    confirmation: PublishReleaseConfirmation,
  ): Promise<ReleaseRecord>;
}

export interface PublishReleaseServiceDeps {
  readonly releases: ReleaseService;
  readonly readiness: ReadinessService;
  readonly tokens: TokenRepository;
  readonly selections: SelectionRepository;
  readonly cipher: Pick<TokenCipher, "decrypt">;
  readonly githubFor: (accessToken: string) => GitHubClient;
}

/** Publication requires a complete SHA so tag targets cannot be ambiguous. */
function matchesCommit(resolvedSha: string, savedSha: string): boolean {
  return /^[0-9a-f]{40}$/i.test(savedSha) && resolvedSha.toLowerCase() === savedSha.toLowerCase();
}

function splitRepositoryName(fullName: string): { owner: string; repo: string } {
  const separator = fullName.indexOf("/");
  if (separator <= 0 || separator === fullName.length - 1) {
    throw new PublishReleaseServiceError("repository_not_selected");
  }
  return { owner: fullName.slice(0, separator), repo: fullName.slice(separator + 1) };
}

function sameRelease(
  existing: Awaited<ReturnType<GitHubClient["getReleaseByTag"]>>,
  release: ReleaseRecord,
): boolean {
  return (
    existing !== null &&
    existing.tagName === release.tag &&
    existing.name === release.tag &&
    existing.body === release.changelog &&
    existing.draft === false &&
    existing.prerelease === false
  );
}

export function createPublishReleaseService(
  deps: PublishReleaseServiceDeps,
): PublishReleaseService {
  async function transition(
    user: UserProfile,
    releaseId: string,
    nextStatus: "PUBLISHING" | "TAG_CREATED" | "PUBLISHED" | "BLOCKED" | "FAILED",
    failure?: { readonly stage: string; readonly code: string },
  ): Promise<ReleaseRecord> {
    try {
      return await deps.releases.transition(user, releaseId, nextStatus, failure);
    } catch (error) {
      const isTransitionConflict =
        error instanceof InvalidReleaseTransitionError ||
        (error instanceof ReleaseServiceError && error.code === "transition_conflict");
      if (isTransitionConflict) {
        const latest = await deps.releases.get(user, releaseId);
        if (
          latest.status === nextStatus ||
          (nextStatus === "TAG_CREATED" && latest.status === "PUBLISHED")
        ) {
          return latest;
        }
        throw new PublishReleaseServiceError("transition_conflict");
      }
      throw error;
    }
  }

  async function recordFailure(
    user: UserProfile,
    release: ReleaseRecord,
    stage: "tag" | "release",
    code: string,
  ): Promise<void> {
    if (release.status === "PUBLISHING" || release.status === "TAG_CREATED") {
      await transition(user, release.id, "FAILED", { stage, code }).catch(() => undefined);
    }
  }

  return {
    async publish(user, releaseId, confirmation) {
      if (!confirmation.confirmed) {
        throw new PublishReleaseServiceError("confirmation_required");
      }

      let release = await deps.releases.get(user, releaseId);
      if (release.status === "PUBLISHED") return release;
      if (!/^[0-9a-f]{40}$/i.test(release.targetCommitSha)) {
        throw new PublishReleaseServiceError("invalid_target_commit");
      }
      if (
        release.status !== "REVIEW" &&
        release.status !== "PUBLISHING" &&
        release.status !== "TAG_CREATED" &&
        release.status !== "FAILED"
      ) {
        throw new PublishReleaseServiceError("invalid_release_state");
      }

      const selectedIds = await deps.selections.listSelectedIds(user.id);
      if (!selectedIds.has(release.repository.githubRepoId)) {
        throw new PublishReleaseServiceError("repository_not_selected");
      }

      const encryptedToken = await deps.tokens.findEncryptedToken(user.id);
      if (encryptedToken === null) throw new PublishReleaseServiceError("sign_in_required");

      let accessToken: string;
      try {
        accessToken = deps.cipher.decrypt(encryptedToken, tokenContext(user.githubId));
      } catch (error) {
        if (error instanceof TokenDecryptionError) {
          throw new PublishReleaseServiceError("sign_in_required");
        }
        throw error;
      }

      const github = deps.githubFor(accessToken);
      let { owner, repo } = splitRepositoryName(release.repository.fullName);

      const runFreshReadiness = async (allowExistingTag: boolean): Promise<void> => {
        let readiness;
        try {
          readiness = await deps.readiness.recheck(user, release.repository.githubRepoId, {
            releaseBranch: release.releaseBranch,
            releaseCommitSha: release.targetCommitSha,
            proposedTag: release.tag,
            allowExistingTag,
          });
        } catch (error) {
          if (error instanceof ReadinessServiceError) {
            throw new PublishReleaseServiceError(
              error.code === "sign_in_required" ? "sign_in_required" : "repository_not_selected",
            );
          }
          throw error;
        }

        const missingWarnings = readiness.summary.acknowledgmentRequiredWarnings.filter(
          (id) => !confirmation.acknowledgedWarningIds.includes(id),
        );
        if (missingWarnings.length > 0) {
          throw new PublishReleaseServiceError("acknowledgment_required", missingWarnings);
        }
        if (!readiness.summary.canPublish) {
          if (release.status === "REVIEW" || release.status === "PUBLISHING") {
            await transition(user, release.id, "BLOCKED");
          } else if (release.status === "TAG_CREATED") {
            await recordFailure(user, release, "release", "readiness_blocked");
          }
          throw new PublishReleaseServiceError(
            "readiness_blocked",
            readiness.summary.blockingFailures,
          );
        }

        ({ owner, repo } = splitRepositoryName(readiness.repository.fullName));

        const currentBranchHead = await github.getBranchHead(owner, repo, release.releaseBranch);
        if (!matchesCommit(currentBranchHead, release.targetCommitSha)) {
          if (release.status === "REVIEW" || release.status === "PUBLISHING") {
            await transition(user, release.id, "BLOCKED");
          } else if (release.status === "TAG_CREATED") {
            await recordFailure(user, release, "release", "branch_moved");
          }
          throw new PublishReleaseServiceError("branch_moved");
        }
      };

      // This fresh read also refreshes the repository name and verifies push permission.
      await runFreshReadiness(true);
      const tagCommit = await github.getTagCommit(owner, repo, release.tag);
      if (tagCommit !== null && !matchesCommit(tagCommit, release.targetCommitSha)) {
        if (release.status === "REVIEW" || release.status === "PUBLISHING") {
          await transition(user, release.id, "BLOCKED");
        }
        throw new PublishReleaseServiceError("tag_conflict");
      }

      if (release.status === "REVIEW") {
        release = await transition(user, release.id, "PUBLISHING");
      } else if (release.status === "FAILED") {
        release = await transition(
          user,
          release.id,
          release.tagCreatedAt === null ? "PUBLISHING" : "TAG_CREATED",
        );
      }

      if (release.status === "PUBLISHING") {
        const currentTagCommit = await github.getTagCommit(owner, repo, release.tag);
        if (currentTagCommit !== null) {
          if (!matchesCommit(currentTagCommit, release.targetCommitSha)) {
            await transition(user, release.id, "BLOCKED").catch(() => undefined);
            throw new PublishReleaseServiceError("tag_conflict");
          }
        } else {
          await runFreshReadiness(false);
          const targetCommitSha = release.targetCommitSha;
          try {
            await github.createAnnotatedTag(
              owner,
              repo,
              release.tag,
              `ShipSafe release ${release.tag}\n\n${release.changelog}`,
              targetCommitSha,
            );
          } catch (error) {
            const recovered = await github.getTagCommit(owner, repo, release.tag).catch(() => null);
            if (recovered !== null && recovered !== undefined) {
              if (recovered.toLowerCase() !== targetCommitSha.toLowerCase()) {
                await transition(user, release.id, "BLOCKED").catch(() => undefined);
                throw new PublishReleaseServiceError("tag_conflict");
              }
            } else {
              await recordFailure(user, release, "tag", "tag_creation_failed");
              throw error;
            }
          }
          const verifiedTagCommit = await github.getTagCommit(owner, repo, release.tag);
          if (verifiedTagCommit?.toLowerCase() !== targetCommitSha.toLowerCase()) {
            await recordFailure(user, release, "tag", "tag_verification_failed");
            throw new PublishReleaseServiceError("tag_conflict");
          }
        }
        release = await transition(user, release.id, "TAG_CREATED");
      }

      if (release.status !== "TAG_CREATED" && release.status !== "PUBLISHED") {
        throw new PublishReleaseServiceError("invalid_release_state");
      }
      if (release.status === "PUBLISHED") return release;

      const verifiedTag = await github.getTagCommit(owner, repo, release.tag);
      if (verifiedTag === null || !matchesCommit(verifiedTag, release.targetCommitSha)) {
        await recordFailure(user, release, "release", "tag_verification_failed");
        throw new PublishReleaseServiceError("tag_missing");
      }

      // This is the final live check immediately before the GitHub Release write.
      await runFreshReadiness(true);
      const existingRelease = await github.getReleaseByTag(owner, repo, release.tag);
      if (existingRelease !== null && !sameRelease(existingRelease, release)) {
        await recordFailure(user, release, "release", "release_conflict");
        throw new PublishReleaseServiceError("release_conflict");
      }

      if (existingRelease === null) {
        try {
          await github.createRelease(owner, repo, {
            tag: release.tag,
            name: release.tag,
            body: release.changelog,
          });
        } catch (error) {
          // GitHub may have completed the request while the response was lost.
          const recovered = await github
            .getReleaseByTag(owner, repo, release.tag)
            .catch(() => null);
          if (!sameRelease(recovered, release)) {
            await recordFailure(user, release, "release", "release_creation_failed");
            throw error;
          }
        }
      }

      const finalRelease = await github.getReleaseByTag(owner, repo, release.tag);
      if (!sameRelease(finalRelease, release)) {
        await recordFailure(user, release, "release", "release_verification_failed");
        throw new PublishReleaseServiceError("release_conflict");
      }

      return transition(user, release.id, "PUBLISHED");
    },
  };
}
