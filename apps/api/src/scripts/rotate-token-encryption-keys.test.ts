import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { EncryptedTokenRecord, TokenRotationRepository } from "../data/token-rotation-repository.js";
import { TokenCipher } from "../security/token-cipher.js";
import { rotateEncryptedTokens } from "./rotate-token-encryption-keys.js";

const oldKey = randomBytes(32);
const newKey = randomBytes(32);
const oldCipher = new TokenCipher(oldKey);
const activeCipher = new TokenCipher({
  activeKeyId: "new",
  keys: new Map([["legacy", oldKey], ["new", newKey]]),
  legacyKey: oldKey,
});

function record(id: string, githubId: bigint, encryptedToken: string): EncryptedTokenRecord {
  return { id, githubId, encryptedToken };
}

function memoryRepository(initial: EncryptedTokenRecord[], raceIds: string[] = []) {
  const rows = new Map(initial.map((row) => [row.id, row]));
  const calls: string[] = [];
  const repository: TokenRotationRepository = {
    async findBatch(afterId, take) {
      return [...rows.values()]
        .filter((row) => afterId === undefined || row.id > afterId)
        .sort((a, b) => a.id.localeCompare(b.id))
        .slice(0, take);
    },
    async replaceIfUnchanged(id, expected, replacement) {
      calls.push(id);
      if (raceIds.includes(id)) return false;
      const current = rows.get(id);
      if (!current || current.encryptedToken !== expected) return false;
      rows.set(id, { ...current, encryptedToken: replacement });
      return true;
    },
  };
  return { repository, rows, calls };
}

describe("rotateEncryptedTokens", () => {
  it("rotates in bounded pages and is safe to resume", async () => {
    const rows = [
      record("a", 101n, oldCipher.encrypt("token-a", "user:101")),
      record("b", 102n, activeCipher.encrypt("token-b", "user:102")),
      record("c", 103n, oldCipher.encrypt("token-c", "user:103")),
    ];
    const memory = memoryRepository(rows);
    const first = await rotateEncryptedTokens({ repository: memory.repository, cipher: activeCipher, maxRecords: 2, batchSize: 1 });
    expect(first).toMatchObject({ scanned: 2, rotated: 1, alreadyCurrent: 1, failed: 0 });
    const second = await rotateEncryptedTokens({ repository: memory.repository, cipher: activeCipher, maxRecords: 5, batchSize: 2 });
    expect(second).toMatchObject({ scanned: 3, rotated: 1, alreadyCurrent: 2, failed: 0 });
    expect(activeCipher.decrypt(memory.rows.get("a")!.encryptedToken, "user:101")).toBe("token-a");
    expect(activeCipher.decrypt(memory.rows.get("c")!.encryptedToken, "user:103")).toBe("token-c");
  });

  it("does not overwrite a concurrent OAuth token update", async () => {
    const memory = memoryRepository([record("a", 101n, oldCipher.encrypt("old-token", "user:101"))], ["a"]);
    const result = await rotateEncryptedTokens({ repository: memory.repository, cipher: activeCipher, maxRecords: 10, batchSize: 10 });
    expect(result.concurrentChanges).toBe(1);
    expect(result.rotated).toBe(0);
  });

  it("stops on an undecryptable record and reports counts only", async () => {
    const memory = memoryRepository([
      record("a", 101n, "v2.unknown.a.b.c"),
      record("b", 102n, oldCipher.encrypt("token-b", "user:102")),
    ]);
    const result = await rotateEncryptedTokens({ repository: memory.repository, cipher: activeCipher, maxRecords: 10, batchSize: 10 });
    expect(result).toMatchObject({ scanned: 1, failed: 1, rotated: 0 });
    expect(memory.calls).toHaveLength(0);
  });

  it("rejects unbounded or invalid batch settings", async () => {
    const memory = memoryRepository([]);
    await expect(rotateEncryptedTokens({ repository: memory.repository, cipher: activeCipher, maxRecords: 5001, batchSize: 10 })).rejects.toThrow(RangeError);
    await expect(rotateEncryptedTokens({ repository: memory.repository, cipher: activeCipher, maxRecords: 10, batchSize: 101 })).rejects.toThrow(RangeError);
  });
});
