import {
  generateSessionToken,
  hashSessionToken,
  isExpired,
  sessionExpiry,
} from "../domain/session-token.js";
import type { SessionRepository } from "../data/session-repository.js";
import type { UserProfile } from "../data/user-repository.js";

export interface CreatedSession {
  /** Raw token for the cookie. Only the hash is stored. */
  readonly token: string;
  readonly expiresAt: Date;
}

export interface AuthenticatedSession {
  readonly expiresAt: Date;
  readonly user: UserProfile;
}

export interface SessionService {
  create(userId: string): Promise<CreatedSession>;
  /** Returns null for unknown or expired tokens (expired ones are deleted). */
  validate(token: string): Promise<AuthenticatedSession | null>;
  /** Logout. Safe to call for tokens that do not exist. */
  destroy(token: string): Promise<void>;
  purgeExpired(): Promise<number>;
}

export interface SessionServiceDeps {
  readonly sessions: SessionRepository;
  readonly now?: () => Date;
}

export function createSessionService(deps: SessionServiceDeps): SessionService {
  const now = deps.now ?? (() => new Date());

  return {
    async create(userId) {
      const token = generateSessionToken();
      const expiresAt = sessionExpiry(now());
      await deps.sessions.create({ id: hashSessionToken(token), userId, expiresAt });
      return { token, expiresAt };
    },

    async validate(token) {
      const id = hashSessionToken(token);
      const stored = await deps.sessions.findWithUser(id);
      if (stored === null) {
        return null;
      }
      if (isExpired(stored.expiresAt, now())) {
        await deps.sessions.delete(id);
        return null;
      }
      return { expiresAt: stored.expiresAt, user: stored.user };
    },

    async destroy(token) {
      await deps.sessions.delete(hashSessionToken(token));
    },

    purgeExpired() {
      return deps.sessions.deleteExpired(now());
    },
  };
}
