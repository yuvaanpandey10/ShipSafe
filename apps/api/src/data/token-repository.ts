import type { PrismaClient } from "./prisma-client.js";

/** The only place that reads an encrypted token back. UserProfile never carries it. */
export interface TokenRepository {
  /** The stored AES-256-GCM payload, or null when the user does not exist. */
  findEncryptedToken(userId: string): Promise<string | null>;
}

export function createTokenRepository(prisma: PrismaClient): TokenRepository {
  return {
    async findEncryptedToken(userId) {
      const row = await prisma.user.findUnique({
        where: { id: userId },
        select: { encryptedToken: true },
      });
      return row === null ? null : row.encryptedToken;
    },
  };
}
