import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * Thrown for every decryption failure (wrong key, wrong context, tampering,
 * malformed input). The message never contains the payload, key or plaintext.
 */
export class TokenDecryptionError extends Error {
  constructor() {
    super("Token could not be decrypted");
    this.name = "TokenDecryptionError";
  }
}

/**
 * AES-256-GCM encryption for GitHub access tokens at rest.
 * Stored format: "v1.<iv>.<authTag>.<ciphertext>" (base64url segments).
 * The context string (for example "user:<githubId>") is authenticated but not
 * encrypted: a payload only decrypts with the same context it was created with.
 */
export class TokenCipher {
  readonly #key: Buffer;

  constructor(key: Buffer) {
    if (key.length !== KEY_BYTES) {
      throw new RangeError(`Encryption key must be exactly ${KEY_BYTES} bytes`);
    }
    this.#key = Buffer.from(key);
  }

  encrypt(plaintext: string, context: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", this.#key, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(context, "utf8"));
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [
      VERSION,
      iv.toString("base64url"),
      tag.toString("base64url"),
      ciphertext.toString("base64url"),
    ].join(".");
  }

  decrypt(payload: string, context: string): string {
    const [version, ivPart, tagPart, dataPart, extra] = payload.split(".");
    if (
      version !== VERSION ||
      ivPart === undefined ||
      tagPart === undefined ||
      dataPart === undefined ||
      extra !== undefined
    ) {
      throw new TokenDecryptionError();
    }

    const iv = Buffer.from(ivPart, "base64url");
    const tag = Buffer.from(tagPart, "base64url");
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
      throw new TokenDecryptionError();
    }

    try {
      const decipher = createDecipheriv("aes-256-gcm", this.#key, iv, { authTagLength: TAG_BYTES });
      decipher.setAAD(Buffer.from(context, "utf8"));
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([
        decipher.update(Buffer.from(dataPart, "base64url")),
        decipher.final(),
      ]);
      return plaintext.toString("utf8");
    } catch {
      throw new TokenDecryptionError();
    }
  }
}
