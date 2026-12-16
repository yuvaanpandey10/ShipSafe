import { createCipheriv, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { TokenCipher, TokenDecryptionError } from "./token-cipher.js";

const FAKE_TOKEN = "fake-github-token-for-tests";
const CONTEXT = "user:12345";

function makeCipher(): TokenCipher {
  return new TokenCipher(randomBytes(32));
}

function makeKeyedCipher(activeKeyId: string, keys: Record<string, Buffer>): TokenCipher {
  return new TokenCipher({
    activeKeyId,
    keys: new Map(Object.entries(keys)),
    legacyKey: keys.legacy ?? randomBytes(32),
  });
}

function makeLegacyPayload(key: Buffer, plaintext: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

describe("TokenCipher", () => {
  it("round-trips a token in the keyed v2 format", () => {
    const cipher = makeCipher();
    const payload = cipher.encrypt(FAKE_TOKEN, CONTEXT);
    expect(payload.startsWith("v2.legacy.")).toBe(true);
    expect(cipher.decrypt(payload, CONTEXT)).toBe(FAKE_TOKEN);
  });

  it("round-trips unicode and long values", () => {
    const cipher = makeCipher();
    const value = "tökén-日本語-" + "x".repeat(5000);
    expect(cipher.decrypt(cipher.encrypt(value, CONTEXT), CONTEXT)).toBe(value);
  });

  it("never stores plaintext", () => {
    const payload = makeCipher().encrypt(FAKE_TOKEN, CONTEXT);
    expect(payload).not.toContain(FAKE_TOKEN);
  });

  it("produces a different payload every time (random IV)", () => {
    const cipher = makeCipher();
    expect(cipher.encrypt(FAKE_TOKEN, CONTEXT)).not.toBe(cipher.encrypt(FAKE_TOKEN, CONTEXT));
  });

  it("decrypts v1 only with the explicit legacy key", () => {
    const legacyKey = randomBytes(32);
    const cipher = new TokenCipher({
      activeKeyId: "new",
      keys: new Map([["new", randomBytes(32)]]),
      legacyKey,
    });
    const legacyPayload = makeLegacyPayload(legacyKey, FAKE_TOKEN, CONTEXT);
    expect(cipher.decrypt(legacyPayload, CONTEXT)).toBe(FAKE_TOKEN);
    expect(cipher.needsRotation(legacyPayload)).toBe(true);
  });

  it("decrypts a previous key by its embedded ID and re-encrypts with the active key", () => {
    const oldKey = randomBytes(32);
    const newKey = randomBytes(32);
    const oldCipher = makeKeyedCipher("old", { old: oldKey });
    const nextCipher = makeKeyedCipher("new", { old: oldKey, new: newKey });
    const oldPayload = oldCipher.encrypt(FAKE_TOKEN, CONTEXT);
    const rotated = nextCipher.reencrypt(oldPayload, CONTEXT);
    expect(rotated.startsWith("v2.new.")).toBe(true);
    expect(nextCipher.decrypt(rotated, CONTEXT)).toBe(FAKE_TOKEN);
    expect(nextCipher.needsRotation(rotated)).toBe(false);
  });

  it("fails closed for an unknown key ID", () => {
    const cipher = makeCipher();
    const payload = cipher.encrypt(FAKE_TOKEN, CONTEXT).replace("v2.legacy.", "v2.unknown.");
    expect(() => cipher.decrypt(payload, CONTEXT)).toThrow(TokenDecryptionError);
  });

  it("fails with a different context (ciphertext cannot be moved to another user)", () => {
    const cipher = makeCipher();
    const payload = cipher.encrypt(FAKE_TOKEN, "user:1");
    expect(() => cipher.decrypt(payload, "user:2")).toThrow(TokenDecryptionError);
  });

  it("detects tampering with the IV, auth tag, and ciphertext", () => {
    const cipher = makeCipher();
    const payload = cipher.encrypt(FAKE_TOKEN, CONTEXT);
    for (const index of [2, 3, 4]) {
      const parts = payload.split(".");
      const bytes = Buffer.from(parts[index] ?? "", "base64url");
      bytes[0] = (bytes[0] ?? 0) ^ 0xff;
      parts[index] = bytes.toString("base64url");
      expect(() => cipher.decrypt(parts.join("."), CONTEXT)).toThrow(TokenDecryptionError);
    }
  });

  it.each([
    ["empty string", ""],
    ["random text", "not-a-payload"],
    ["wrong version", "v3.AAAA.BBBB.CCCC"],
    ["too few segments", "v2.key.AAAA.BBBB"],
    ["too many segments", "v2.key.AAAA.BBBB.CCCC.DDDD"],
    ["short IV and tag", "v2.key.AAAA.BBBB.CCCC"],
  ])("rejects malformed input: %s", (_name, payload) => {
    expect(() => makeCipher().decrypt(payload, CONTEXT)).toThrow(TokenDecryptionError);
  });

  it("does not leak the token or payload in error messages", () => {
    const payload = makeCipher().encrypt(FAKE_TOKEN, CONTEXT);
    try {
      makeCipher().decrypt(payload, CONTEXT);
      expect.unreachable("decrypt should have thrown");
    } catch (error) {
      const message = String(error);
      expect(message).not.toContain(FAKE_TOKEN);
      expect(message).not.toContain(payload);
    }
  });

  it("rejects keys that are not exactly 32 bytes", () => {
    expect(() => new TokenCipher(Buffer.alloc(16))).toThrow(RangeError);
    expect(() => new TokenCipher(Buffer.alloc(33))).toThrow(RangeError);
  });

  it("is not affected by later changes to supplied key buffers", () => {
    const key = randomBytes(32);
    const cipher = new TokenCipher(key);
    const payload = cipher.encrypt(FAKE_TOKEN, CONTEXT);
    key.fill(0);
    expect(cipher.decrypt(payload, CONTEXT)).toBe(FAKE_TOKEN);
  });

  it("authenticates the embedded key ID", () => {
    const shared = randomBytes(32);
    const cipher = new TokenCipher({
      activeKeyId: "primary",
      keys: new Map([
        ["primary", shared],
        ["alias", shared],
      ]),
    });
    const payload = cipher.encrypt(FAKE_TOKEN, CONTEXT).replace("v2.primary.", "v2.alias.");
    expect(() => cipher.decrypt(payload, CONTEXT)).toThrow(TokenDecryptionError);
  });

  it("fails closed on legacy v1 data after the legacy key is retired", () => {
    const payload = makeLegacyPayload(randomBytes(32), FAKE_TOKEN, CONTEXT);
    const cipher = new TokenCipher({
      activeKeyId: "active",
      keys: new Map([["active", randomBytes(32)]]),
    });
    expect(() => cipher.decrypt(payload, CONTEXT)).toThrow(TokenDecryptionError);
  });

  it("rejects a keyring without its active key", () => {
    expect(
      () =>
        new TokenCipher({
          activeKeyId: "missing",
          keys: new Map(),
          legacyKey: randomBytes(32),
        }),
    ).toThrow(RangeError);
  });
});
