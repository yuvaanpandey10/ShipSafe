import type {
  CreateReleaseRecordInput,
  ReleaseRecord,
  ReleaseRepository,
} from "../data/release-repository.js";
import type { UserProfile } from "../data/user-repository.js";
import { assertReleaseTransition, type ReleaseStatus } from "../domain/release-lifecycle.js";

export type ReleaseServiceErrorCode =
  "repository_not_selected" | "release_not_found" | "idempotency_conflict" | "transition_conflict";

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

export interface ReleaseService {
  createDraft(user: UserProfile, input: CreateReleaseInput): Promise<ReleaseRecord>;
  get(user: UserProfile, releaseId: string): Promise<ReleaseRecord>;
  transition(
    user: UserProfile,
    releaseId: string,
    nextStatus: ReleaseStatus,
    failure?: { readonly stage: string; readonly code: string },
  ): Promise<ReleaseRecord>;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }

  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) =>
      (left < right ? -1 : left > right ? 1 : 0),
    );
    return `{${entries
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(",")}}`;
  }

  return JSON.stringify(value) ?? "null";
}

function sameIntent(existing: ReleaseRecord, input: CreateReleaseInput): boolean {
  return (
    existing.repository.githubRepoId === input.githubRepoId &&
    existing.releaseBranch === input.releaseBranch &&
    existing.targetCommitSha === input.targetCommitSha &&
    existing.version === input.version &&
    existing.tag === input.tag &&
    existing.changelog === input.changelog &&
    canonicalJson(existing.readinessSnapshot) === canonicalJson(input.readinessSnapshot)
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
