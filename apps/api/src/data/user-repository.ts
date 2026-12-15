import type { PrismaClient } from "./prisma-client.js";

/** The user fields that are safe to hand to other layers. Never the token. */
export interface UserProfile {
  readonly id: string;
  readonly githubId: bigint;
  readonly username: string;
  readonly avatarUrl: string;
}

export interface UpsertUserInput {
  readonly githubId: bigint;
  readonly username: string;
  readonly avatarUrl: string;
  /** Already encrypted with TokenCipher. */
  readonly encryptedToken: string;
}

export interface UserRepository {
  upsertFromGitHub(input: UpsertUserInput): Promise<UserProfile>;
}

const profileSelect = { id: true, githubId: true, username: true, avatarUrl: true } as const;

export function createUserRepository(prisma: PrismaClient): UserRepository {
  return {
    upsertFromGitHub(input) {
      return prisma.user.upsert({
        where: { githubId: input.githubId },
        create: {
          githubId: input.githubId,
          username: input.username,
          avatarUrl: input.avatarUrl,
          encryptedToken: input.encryptedToken,
        },
        update: {
          username: input.username,
          avatarUrl: input.avatarUrl,
          encryptedToken: input.encryptedToken,
        },
        select: profileSelect,
      });
    },
  };
}
