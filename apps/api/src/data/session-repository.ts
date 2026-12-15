import type { PrismaClient } from "./prisma-client.js";
import type { UserProfile } from "./user-repository.js";

export interface StoredSession {
  readonly id: string;
  readonly expiresAt: Date;
  readonly user: UserProfile;
}

export interface CreateSessionInput {
  /** SHA-256 hash of the cookie token. */
  readonly id: string;
  readonly userId: string;
  readonly expiresAt: Date;
}

export interface SessionRepository {
  create(input: CreateSessionInput): Promise<void>;
  findWithUser(id: string): Promise<StoredSession | null>;
  delete(id: string): Promise<void>;
  deleteExpired(now: Date): Promise<number>;
}

export function createSessionRepository(prisma: PrismaClient): SessionRepository {
  return {
    async create(input) {
      await prisma.session.create({
        data: { id: input.id, userId: input.userId, expiresAt: input.expiresAt },
      });
    },
    findWithUser(id) {
      return prisma.session.findUnique({
        where: { id },
        select: {
          id: true,
          expiresAt: true,
          user: { select: { id: true, githubId: true, username: true, avatarUrl: true } },
        },
      });
    },
    async delete(id) {
      await prisma.session.deleteMany({ where: { id } });
    },
    async deleteExpired(now) {
      const result = await prisma.session.deleteMany({ where: { expiresAt: { lte: now } } });
      return result.count;
    },
  };
}
