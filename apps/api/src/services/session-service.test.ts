import { beforeEach, describe, expect, it } from "vitest";
import type { CreateSessionInput, SessionRepository } from "../data/session-repository.js";
import type { UserProfile } from "../data/user-repository.js";
import { SESSION_TTL_MS, hashSessionToken } from "../domain/session-token.js";
import { createSessionService } from "./session-service.js";

const USER: UserProfile = {
  id: "user-1",
  githubId: 12345n,
  username: "octocat",
  avatarUrl: "https://example.test/a.png",
};

function createFakeRepository() {
  const rows = new Map<string, CreateSessionInput>();
  const repository: SessionRepository = {
    create(input) {
      rows.set(input.id, input);
      return Promise.resolve();
    },
    findWithUser(id) {
      const row = rows.get(id);
      return Promise.resolve(row ? { id: row.id, expiresAt: row.expiresAt, user: USER } : null);
    },
    delete(id) {
      rows.delete(id);
      return Promise.resolve();
    },
    deleteExpired(now) {
      let count = 0;
      for (const [id, row] of rows) {
        if (row.expiresAt.getTime() <= now.getTime()) {
          rows.delete(id);
          count += 1;
        }
      }
      return Promise.resolve(count);
    },
  };
  return { rows, repository };
}

describe("session service", () => {
  let clock: Date;
  let fake: ReturnType<typeof createFakeRepository>;
  let service: ReturnType<typeof createSessionService>;

  beforeEach(() => {
    clock = new Date("2026-01-01T00:00:00.000Z");
    fake = createFakeRepository();
    service = createSessionService({ sessions: fake.repository, now: () => clock });
  });

  it("stores only the hash of the token, never the token itself", async () => {
    const { token, expiresAt } = await service.create(USER.id);
    const ids = [...fake.rows.keys()];
    expect(ids).toEqual([hashSessionToken(token)]);
    expect(ids).not.toContain(token);
    expect(expiresAt.getTime() - clock.getTime()).toBe(SESSION_TTL_MS);
  });

  it("validates a fresh session and returns the user without a token field", async () => {
    const { token } = await service.create(USER.id);
    const session = await service.validate(token);
    expect(session?.user).toEqual(USER);
    expect(session?.user).not.toHaveProperty("encryptedToken");
  });

  it("is valid just before expiry and invalid at expiry (and deletes the row)", async () => {
    const { token, expiresAt } = await service.create(USER.id);
    clock = new Date(expiresAt.getTime() - 1);
    expect(await service.validate(token)).not.toBeNull();
    clock = expiresAt;
    expect(await service.validate(token)).toBeNull();
    expect(fake.rows.size).toBe(0);
  });

  it("returns null for unknown, empty and garbage tokens", async () => {
    await service.create(USER.id);
    expect(await service.validate("unknown-token")).toBeNull();
    expect(await service.validate("")).toBeNull();
    expect(await service.validate("x".repeat(10_000))).toBeNull();
  });

  it("destroy logs the session out and is safe to repeat", async () => {
    const { token } = await service.create(USER.id);
    await service.destroy(token);
    expect(await service.validate(token)).toBeNull();
    await expect(service.destroy(token)).resolves.toBeUndefined();
    await expect(service.destroy("never-existed")).resolves.toBeUndefined();
  });

  it("purgeExpired removes only expired sessions", async () => {
    const old = await service.create(USER.id);
    clock = new Date(clock.getTime() + SESSION_TTL_MS + 1000);
    const fresh = await service.create(USER.id);
    expect(await service.purgeExpired()).toBe(1);
    expect(await service.validate(old.token)).toBeNull();
    expect(await service.validate(fresh.token)).not.toBeNull();
  });
});
