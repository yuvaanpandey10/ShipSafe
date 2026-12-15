import type { PrismaClient } from "./prisma-client.js";

export interface SaveSelectionInput {
  readonly ownerUserId: string;
  readonly githubRepoId: bigint;
  readonly fullName: string;
  readonly defaultBranch: string;
}

export interface SelectionRepository {
  /** GitHub ids of the repositories this user has selected. */
  listSelectedIds(ownerUserId: string): Promise<ReadonlySet<bigint>>;
  /** Selecting the same repository twice only refreshes its name and branch. */
  save(input: SaveSelectionInput): Promise<void>;
}

export function createSelectionRepository(prisma: PrismaClient): SelectionRepository {
  return {
    async listSelectedIds(ownerUserId) {
      const rows = await prisma.repository.findMany({
        where: { ownerUserId },
        select: { githubRepoId: true },
      });
      return new Set(rows.map((row) => row.githubRepoId));
    },

    async save(input) {
      await prisma.repository.upsert({
        where: {
          ownerUserId_githubRepoId: {
            ownerUserId: input.ownerUserId,
            githubRepoId: input.githubRepoId,
          },
        },
        create: {
          ownerUserId: input.ownerUserId,
          githubRepoId: input.githubRepoId,
          fullName: input.fullName,
          defaultBranch: input.defaultBranch,
        },
        update: { fullName: input.fullName, defaultBranch: input.defaultBranch },
      });
    },
  };
}
