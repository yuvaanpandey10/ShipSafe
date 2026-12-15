import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const STATE_BYTES = 32;

/** Random value that ties the OAuth callback to the browser that started it. */
export function generateOAuthState(): string {
  return randomBytes(STATE_BYTES).toString("base64url");
}

/** Constant-time comparison. A missing or empty expected state never matches. */
export function statesMatch(expected: string | undefined, received: string): boolean {
  if (expected === undefined || expected.length === 0) {
    return false;
  }
  const a = createHash("sha256").update(expected, "utf8").digest();
  const b = createHash("sha256").update(received, "utf8").digest();
  return timingSafeEqual(a, b);
}
