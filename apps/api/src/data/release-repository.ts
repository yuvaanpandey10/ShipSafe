import type { Release as PrismaRelease, Prisma } from "../generated/prisma/client.js";
import type { PrismaClient } from "./prisma-client.js";
import type { ReleaseStatus } from "../domain/release-lifecycle.js";

export interface CreateReleaseRecordInput {
  readonly ownerUserId: string;
  readonly githubRepoId: bigint;
  readonly idempotencyKey: string;
  readonly releaseBranch: string;
  readonly targetCommitSha: string;
  readonly version: string;
  readonly tag: string;
  readonly changelog: string;
  readonly readinessSnapshot: Readonly<Record<string, unknown>>;
}

export type ReleaseRecord = PrismaRelease & {
  readonly repository: { readonly githubRepoId: bigint; readonly fullName: string };
};

export interface ListOwnedReleasesInput {
  readonly ownerUserId: string;
  readonly githubRepoId?: bigint;
  readonly before?: { readonly createdAt: Date; readonly id: string };
  readonly take: number;
  readonly includeArchived?: boolean;
}

export interface TransitionReleaseRecordInput {
  readonly id: string;
  readonly ownerUserId: string;
  readonly currentStatus: ReleaseStatus;
  readonly nextStatus: ReleaseStatus;
  readonly failureStage?: string | null;
  readonly failureCode?: string | null;
}

export interface ReleaseRepository {
  findOwned(id: string, ownerUserId: string): Promise<ReleaseRecord | null>;
  listOwned(input: ListOwnedReleasesInput): Promise<ReleaseRecord[]>;
  findByIdempotencyKey(ownerUserId: string, idempotencyKey: string): Promise<ReleaseRecord | null>;
  findMatchingReview(input: {
    ownerUserId: string;
    githubRepoId: bigint;
    releaseBranch: string;
    targetCommitSha: string;
    version: string;
    tag: string;
    changelog: string;
  }): Promise<ReleaseRecord | null>;
  create(input: CreateReleaseRecordInput): Promise<ReleaseRecord | null>;
  transition(input: TransitionReleaseRecordInput): Promise<ReleaseRecord | null>;
  deleteReviewOwned(id: string, ownerUserId: string): Promise<boolean>;
  deleteAllOwnedReviews(ownerUserId: string): Promise<number>;
  archivePublishedOwned(id: string, ownerUserId: string): Promise<boolean>;
  restorePublishedOwned(id: string, ownerUserId: string): Promise<boolean>;
  deleteHistoryOwned(id: string, ownerUserId: string): Promise<boolean>;
  deleteAllOwnedEligibleHistory(ownerUserId: string): Promise<number>;
}

const releaseInclude = {
  repository: { select: { githubRepoId: true, fullName: true } },
} as const;

export function createReleaseRepository(prisma: PrismaClient): ReleaseRepository {
  return {
    findOwned(id, ownerUserId) {
      return prisma.release.findFirst({
        where: { id, ownerUserId },
        include: releaseInclude,
      }) as Promise<ReleaseRecord | null>;
    },

    listOwned(input) {
      return prisma.release.findMany({
        where: {
          ownerUserId: input.ownerUserId,
          ...(input.includeArchived ? {} : { archivedAt: null }),
          ...(input.githubRepoId === undefined
            ? {}
            : { repository: { githubRepoId: input.githubRepoId } }),
          ...(input.before === undefined
            ? {}
            : {
                OR: [
                  { createdAt: { lt: input.before.createdAt } },
                  { createdAt: input.before.createdAt, id: { lt: input.before.id } },
                ],
              }),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: input.take,
        include: releaseInclude,
      }) as Promise<ReleaseRecord[]>;
    },

    findByIdempotencyKey(ownerUserId, idempotencyKey) {
      return prisma.release.findFirst({
        where: { ownerUserId, idempotencyKey },
        include: releaseInclude,
      }) as Promise<ReleaseRecord | null>;
    },

    findMatchingReview(input) {
      return prisma.release.findFirst({
        where: {
          ownerUserId: input.ownerUserId,
          status: "REVIEW",
          releaseBranch: input.releaseBranch,
          targetCommitSha: input.targetCommitSha,
          version: input.version,
          tag: input.tag,
          changelog: input.changelog,
          repository: { githubRepoId: input.githubRepoId },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: releaseInclude,
      }) as Promise<ReleaseRecord | null>;
    },

    async create(input) {
      const repository = await prisma.repository.findFirst({
        where: {
          ownerUserId: input.ownerUserId,
          githubRepoId: input.githubRepoId,
        },
        select: { id: true },
      });

      if (repository === null) return null;

      return prisma.release.create({
        data: {
          ownerUserId: input.ownerUserId,
          repositoryId: repository.id,
          idempotencyKey: input.idempotencyKey,
          releaseBranch: input.releaseBranch,
          targetCommitSha: input.targetCommitSha,
          version: input.version,
          tag: input.tag,
          changelog: input.changelog,
          readinessSnapshot: input.readinessSnapshot as Prisma.InputJsonValue,
        },
        include: releaseInclude,
      }) as Promise<ReleaseRecord>;
    },

    async deleteReviewOwned(id, ownerUserId) {
      const deleted = await prisma.release.deleteMany({
        where: { id, ownerUserId, status: "REVIEW" },
      });
      return deleted.count === 1;
    },

    async deleteAllOwnedReviews(ownerUserId) {
      const deleted = await prisma.release.deleteMany({
        where: { ownerUserId, status: "REVIEW" },
      });
      return deleted.count;
    },

    async archivePublishedOwned(id, ownerUserId) {
      const changed = await prisma.release.updateMany({
        where: { id, ownerUserId, status: "PUBLISHED", archivedAt: null },
        data: { archivedAt: new Date() },
      });
      return changed.count === 1;
    },

    async restorePublishedOwned(id, ownerUserId) {
      const changed = await prisma.release.updateMany({
        where: { id, ownerUserId, status: "PUBLISHED", archivedAt: { not: null } },
        data: { archivedAt: null },
      });
      return changed.count === 1;
    },

    async deleteHistoryOwned(id, ownerUserId) {
      const deleted = await prisma.release.deleteMany({
        where: { id, ownerUserId, status: { in: ["REVIEW", "PUBLISHED"] } },
      });
      return deleted.count === 1;
    },

    async deleteAllOwnedEligibleHistory(ownerUserId) {
      const deleted = await prisma.release.deleteMany({
        where: { ownerUserId, status: { in: ["REVIEW", "PUBLISHED"] } },
      });
      return deleted.count;
    },

    async transition(input) {
      const data: Prisma.ReleaseUpdateManyMutationInput = {
        status: input.nextStatus,
      };

      if (input.currentStatus === "REVIEW" && input.nextStatus === "PUBLISHING") {
        data.confirmedAt = new Date();
      }

      if (input.nextStatus === "TAG_CREATED") {
        data.tagCreatedAt = new Date();
        data.failureStage = null;
        data.failureCode = null;
      } else if (input.nextStatus === "PUBLISHED") {
        data.publishedAt = new Date();
        data.failureStage = null;
        data.failureCode = null;
      } else if (input.nextStatus === "FAILED") {
        data.failureStage = input.failureStage ?? null;
        data.failureCode = input.failureCode ?? null;
      } else if (input.currentStatus === "FAILED") {
        data.failureStage = null;
        data.failureCode = null;
      }

      const changed = await prisma.release.updateMany({
        where: {
          id: input.id,
          ownerUserId: input.ownerUserId,
          status: input.currentStatus,
        },
        data,
      });

      if (changed.count !== 1) return null;

      return prisma.release.findFirst({
        where: { id: input.id, ownerUserId: input.ownerUserId },
        include: releaseInclude,
      }) as Promise<ReleaseRecord | null>;
    },
  };
}
