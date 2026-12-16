import type { PrismaClient } from "./prisma-client.js";

export interface EncryptedTokenRecord {
  readonly id: string;
  readonly githubId: bigint;
  readonly encryptedToken: string;
}

export interface TokenRotationRepository {
  findBatch(afterId: string | undefined, take: number): Promise<readonly EncryptedTokenRecord[]>;
  replaceIfUnchanged(
    id: string,
    expectedCiphertext: string,
    nextCiphertext: string,
  ): Promise<boolean>;
}

export function createTokenRotationRepository(prisma: PrismaClient): TokenRotationRepository {
  return {
    async findBatch(afterId, take) {
      return prisma.user.findMany({
        where: afterId === undefined ? {} : { id: { gt: afterId } },
        orderBy: { id: "asc" },
        take,
        select: { id: true, githubId: true, encryptedToken: true },
      });
    },

    async replaceIfUnchanged(id, expectedCiphertext, nextCiphertext) {
      const result = await prisma.user.updateMany({
        where: { id, encryptedToken: expectedCiphertext },
        data: { encryptedToken: nextCiphertext },
      });
      return result.count === 1;
    },
  };
}
