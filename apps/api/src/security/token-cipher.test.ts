import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { TokenCipher, TokenDecryptionError } from "./token-cipher.js";

const FAKE_TOKEN = "fake-github-token-for-tests";
const CONTEXT = "user:12345";

function makeCipher(): TokenCipher {
  return new TokenCipher(randomBytes(32));
}

/** Flips the first byte of one payload segment (0 = version, 1 = iv, 2 = tag, 3 = ciphertext). */
function tamper(payload: string, index: number): string {
  const parts = payload.split(".");
  const bytes = Buffer.from(parts[index] ?? "", "base64url");
  bytes[0] = (bytes[0] ?? 0) ^ 0xff;
  parts[index] = bytes.toString("base64url");
  return parts.join(".");
}

describe("TokenCipher", () => {
  it("round-trips a token", () => {
    const cipher = makeCipher();
    const payload = cipher.encrypt(FAKE_TOKEN, CONTEXT);
    expect(cipher.decrypt(payload, CONTEXT)).toBe(FAKE_TOKEN);
  });

  it("round-trips unicode and long values", () => {
    const cipher = makeCipher();
    const value = "tökén-日本語-" + "x".repeat(5000);
    expect(cipher.decrypt(cipher.encrypt(value, CONTEXT), CONTEXT)).toBe(value);
  });

  it("uses the v1 format and never contains the plaintext", () => {
    const payload = makeCipher().encrypt(FAKE_TOKEN, CONTEXT);
    expect(payload.startsWith("v1.")).toBe(true);
    expect(payload.split(".")).toHaveLength(4);
    expect(payload).not.toContain(FAKE_TOKEN);
  });

  it("produces a different payload every time (random IV)", () => {
    const cipher = makeCipher();
    expect(cipher.encrypt(FAKE_TOKEN, CONTEXT)).not.toBe(cipher.encrypt(FAKE_TOKEN, CONTEXT));
  });

  it("fails with a different key", () => {
    const payload = makeCipher().encrypt(FAKE_TOKEN, CONTEXT);
    expect(() => makeCipher().decrypt(payload, CONTEXT)).toThrow(TokenDecryptionError);
  });

  it("fails with a different context (ciphertext cannot be moved to another user)", () => {
    const cipher = makeCipher();
    const payload = cipher.encrypt(FAKE_TOKEN, "user:1");
    expect(() => cipher.decrypt(payload, "user:2")).toThrow(TokenDecryptionError);
  });

  it.each([
    ["version", 0],
    ["iv", 1],
    ["auth tag", 2],
    ["ciphertext", 3],
  ])("detects tampering with the %s", (_name, index) => {
    const cipher = makeCipher();
    const payload = cipher.encrypt(FAKE_TOKEN, CONTEXT);
    expect(() => cipher.decrypt(tamper(payload, index), CONTEXT)).toThrow(TokenDecryptionError);
  });

  it.each([
    ["empty string", ""],
    ["random text", "not-a-payload"],
    ["wrong version", "v2.AAAA.BBBB.CCCC"],
    ["too few segments", "v1.AAAA.BBBB"],
    ["too many segments", "v1.AAAA.BBBB.CCCC.DDDD"],
    ["short iv and tag", "v1.AAAA.BBBB.CCCC"],
  ])("rejects malformed input: %s", (_name, payload) => {
    expect(() => makeCipher().decrypt(payload, CONTEXT)).toThrow(TokenDecryptionError);
  });

  it("rejects a truncated auth tag", () => {
    const cipher = makeCipher();
    const parts = cipher.encrypt(FAKE_TOKEN, CONTEXT).split(".");
    parts[2] = Buffer.from(parts[2] ?? "", "base64url")
      .subarray(0, 8)
      .toString("base64url");
    expect(() => cipher.decrypt(parts.join("."), CONTEXT)).toThrow(TokenDecryptionError);
  });

  it("does not leak the token or payload in error messages", () => {
    const cipher = makeCipher();
    const payload = cipher.encrypt(FAKE_TOKEN, CONTEXT);
    try {
      makeCipher().decrypt(payload, CONTEXT);
      expect.unreachable("decrypt should have thrown");
    } catch (error) {
      const text = String(error);
      expect(text).not.toContain(FAKE_TOKEN);
      expect(text).not.toContain(payload);
    }
  });

  it("rejects keys that are not exactly 32 bytes", () => {
    expect(() => new TokenCipher(Buffer.alloc(16))).toThrow(RangeError);
    expect(() => new TokenCipher(Buffer.alloc(33))).toThrow(RangeError);
  });

  it("is not affected by later changes to the key buffer", () => {
    const key = randomBytes(32);
    const cipher = new TokenCipher(key);
    const payload = cipher.encrypt(FAKE_TOKEN, CONTEXT);
    key.fill(0);
    expect(cipher.decrypt(payload, CONTEXT)).toBe(FAKE_TOKEN);
  });
});
