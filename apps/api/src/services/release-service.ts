import type {
  CreateReleaseRecordInput,
  ReleaseRecord,
  ReleaseRepository,
} from "../data/release-repository.js";
import type { UserProfile } from "../data/user-repository.js";
import { assertReleaseTransition, type ReleaseStatus } from "../domain/release-lifecycle.js";

export type ReleaseServiceErrorCode =
  | "repository_not_selected"
  | "release_not_found"
  | "idempotency_conflict"
  | "transition_conflict"
  | "invalid_cursor"
  | "draft_not_deletable"
  | "history_record_not_deletable"
  | "history_archive_conflict";

export class ReleaseServiceError extends Error {
  readonly code: ReleaseServiceErrorCode;

  constructor(code: ReleaseServiceErrorCode) {
    super(`Release request failed: ${code}`);
    this.name = "ReleaseServiceError";
    this.code = code;
  }
}

export interface CreateReleaseInput {
  readonly githubRepoId: bigint;
  readonly idempotencyKey: string;
  readonly releaseBranch: string;
  readonly targetCommitSha: string;
  readonly version: string;
  readonly tag: string;
  readonly changelog: string;
  readonly readinessSnapshot: Readonly<Record<string, unknown>>;
}

export interface ReleaseHistoryInput {
  readonly githubRepoId?: bigint;
  readonly limit: number;
  readonly cursor?: string;
  readonly includeArchived?: boolean;
}

export interface ReleaseHistoryPage {
  readonly releases: ReleaseRecord[];
  readonly hasMore: boolean;
  readonly nextCursor: string | null;
}

export interface ReleaseService {
  createDraft(user: UserProfile, input: CreateReleaseInput): Promise<ReleaseRecord>;
  get(user: UserProfile, releaseId: string): Promise<ReleaseRecord>;
  list(user: UserProfile, input: ReleaseHistoryInput): Promise<ReleaseHistoryPage>;
  deleteDraft(user: UserProfile, releaseId: string): Promise<void>;
  deleteAllDrafts(user: UserProfile): Promise<number>;
  archivePublished(user: UserProfile, releaseId: string): Promise<void>;
  restorePublished(user: UserProfile, releaseId: string): Promise<void>;
  deleteHistoryRecord(user: UserProfile, releaseId: string): Promise<void>;
  clearEligibleHistory(user: UserProfile): Promise<number>;
  transition(
    user: UserProfile,
    releaseId: string,
    nextStatus: ReleaseStatus,
    failure?: { readonly stage: string; readonly code: string },
  ): Promise<ReleaseRecord>;
}

/** The readiness snapshot is audit evidence, not part of the user's release intent. */
function sameIntent(existing: ReleaseRecord, input: CreateReleaseInput): boolean {
  return (
    existing.repository.githubRepoId === input.githubRepoId &&
    existing.releaseBranch === input.releaseBranch &&
    existing.targetCommitSha === input.targetCommitSha &&
    existing.version === input.version &&
    existing.tag === input.tag &&
    existing.changelog === input.changelog
  );
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

export function createReleaseService(deps: {
  readonly releases: ReleaseRepository;
}): ReleaseService {
  return {
    async createDraft(user, input) {
      const existing = await deps.releases.findByIdempotencyKey(user.id, input.idempotencyKey);

      if (existing !== null) {
        if (!sameIntent(existing, input)) {
          throw new ReleaseServiceError("idempotency_conflict");
        }
        return existing;
      }

      // Idempotency keys protect retries of one request. Match the immutable
      // release intent as well so a fresh review session cannot create a
      // second REVIEW draft for the same repository/commit/version/tag/notes.
      const matchingDraft = await deps.releases.findMatchingReview({
        ownerUserId: user.id,
        githubRepoId: input.githubRepoId,
        releaseBranch: input.releaseBranch,
        targetCommitSha: input.targetCommitSha,
        version: input.version,
        tag: input.tag,
        changelog: input.changelog,
      });

      if (matchingDraft !== null) return matchingDraft;

      const createInput: CreateReleaseRecordInput = {
        ...input,
        ownerUserId: user.id,
      };

      let created: ReleaseRecord | null;

      try {
        created = await deps.releases.create(createInput);
      } catch (error) {
        if (!isUniqueConstraintError(error)) throw error;

        // Another request may have won the unique idempotency-key race.
        const concurrent = await deps.releases.findByIdempotencyKey(user.id, input.idempotencyKey);

        if (concurrent === null) throw error;

        if (!sameIntent(concurrent, input)) {
          throw new ReleaseServiceError("idempotency_conflict");
        }

        return concurrent;
      }

      if (created === null) {
        throw new ReleaseServiceError("repository_not_selected");
      }

      return created;
    },

    async get(user, releaseId) {
      const release = await deps.releases.findOwned(releaseId, user.id);
      if (release === null) throw new ReleaseServiceError("release_not_found");
      return release;
    },

    async list(user, input) {
      let before: { createdAt: Date; id: string } | undefined;
      if (input.cursor !== undefined) {
        const cursorRelease = await deps.releases.findOwned(input.cursor, user.id);
        if (
          cursorRelease === null ||
          (input.githubRepoId !== undefined &&
            cursorRelease.repository.githubRepoId !== input.githubRepoId)
        ) {
          throw new ReleaseServiceError("invalid_cursor");
        }
        before = { createdAt: cursorRelease.createdAt, id: cursorRelease.id };
      }

      const rows = await deps.releases.listOwned({
        ownerUserId: user.id,
        ...(input.githubRepoId === undefined ? {} : { githubRepoId: input.githubRepoId }),
        ...(before === undefined ? {} : { before }),
        take: input.limit + 1,
        ...(input.includeArchived ? { includeArchived: true } : {}),
      });
      const hasMore = rows.length > input.limit;
      const releases = hasMore ? rows.slice(0, input.limit) : rows;
      return {
        releases,
        hasMore,
        nextCursor: hasMore ? (releases.at(-1)?.id ?? null) : null,
      };
    },

    async deleteDraft(user, releaseId) {
      const current = await deps.releases.findOwned(releaseId, user.id);
      if (current === null) throw new ReleaseServiceError("release_not_found");
      // Only an unstarted REVIEW draft is safe to delete. Publishing and
      // checkpointed/failed attempts may already have GitHub-side effects.
      if (current.status !== "REVIEW") {
        throw new ReleaseServiceError("draft_not_deletable");
      }
      const deleted = await deps.releases.deleteReviewOwned(releaseId, user.id);
      if (!deleted) throw new ReleaseServiceError("draft_not_deletable");
    },

    async deleteAllDrafts(user) {
      return deps.releases.deleteAllOwnedReviews(user.id);
    },

    async archivePublished(user, releaseId) {
      const current = await deps.releases.findOwned(releaseId, user.id);
      if (current === null) throw new ReleaseServiceError("release_not_found");
      if (current.status !== "PUBLISHED" || current.archivedAt !== null) {
        throw new ReleaseServiceError("history_archive_conflict");
      }
      if (!(await deps.releases.archivePublishedOwned(releaseId, user.id))) {
        throw new ReleaseServiceError("history_archive_conflict");
      }
    },

    async restorePublished(user, releaseId) {
      const current = await deps.releases.findOwned(releaseId, user.id);
      if (current === null) throw new ReleaseServiceError("release_not_found");
      if (current.status !== "PUBLISHED" || current.archivedAt === null) {
        throw new ReleaseServiceError("history_archive_conflict");
      }
      if (!(await deps.releases.restorePublishedOwned(releaseId, user.id))) {
        throw new ReleaseServiceError("history_archive_conflict");
      }
    },

    async deleteHistoryRecord(user, releaseId) {
      const current = await deps.releases.findOwned(releaseId, user.id);
      if (current === null) throw new ReleaseServiceError("release_not_found");
      if (current.status !== "REVIEW" && current.status !== "PUBLISHED") {
        throw new ReleaseServiceError("history_record_not_deletable");
      }
      if (!(await deps.releases.deleteHistoryOwned(releaseId, user.id))) {
        throw new ReleaseServiceError("history_record_not_deletable");
      }
    },

    async clearEligibleHistory(user) {
      return deps.releases.deleteAllOwnedEligibleHistory(user.id);
    },

    async transition(user, releaseId, nextStatus, failure) {
      const current = await deps.releases.findOwned(releaseId, user.id);
      if (current === null) throw new ReleaseServiceError("release_not_found");

      assertReleaseTransition(current.status as ReleaseStatus, nextStatus, current.tagCreatedAt);

      const updated = await deps.releases.transition({
        id: releaseId,
        ownerUserId: user.id,
        currentStatus: current.status as ReleaseStatus,
        nextStatus,
        failureStage: failure?.stage ?? null,
        failureCode: failure?.code ?? null,
      });

      if (updated === null) {
        throw new ReleaseServiceError("transition_conflict");
      }

      return updated;
    },
  };
}
