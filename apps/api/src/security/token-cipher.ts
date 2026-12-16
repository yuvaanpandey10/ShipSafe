import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const LEGACY_VERSION = "v1";
const KEYED_VERSION = "v2";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

export interface TokenEncryptionKeyring {
  readonly activeKeyId: string;
  readonly keys: ReadonlyMap<string, Buffer>;
  /** Explicit key used only for legacy v1 records. */
  readonly legacyKey?: Buffer;
}

/** Thrown for every decryption failure without exposing payloads, keys, or plaintext. */
export class TokenDecryptionError extends Error {
  constructor() {
    super("Token could not be decrypted");
    this.name = "TokenDecryptionError";
  }
}

function assertKey(key: Buffer): void {
  if (key.length !== KEY_BYTES) {
    throw new RangeError(`Encryption key must be exactly ${KEY_BYTES} bytes`);
  }
}

function decodeSegment(value: string): Buffer {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) {
    throw new TokenDecryptionError();
  }
  const decoded = Buffer.from(value, "base64url");
  if (decoded.toString("base64url") !== value) {
    throw new TokenDecryptionError();
  }
  return decoded;
}

/**
 * AES-256-GCM token encryption.
 * New records use v2.<keyId>.<iv>.<authTag>.<ciphertext>; v1 records are
 * decrypted only with the explicitly configured legacy key.
 * The user context remains in AAD; v2 also authenticates its version and key ID.
 */
export class TokenCipher {
  readonly #keys: ReadonlyMap<string, Buffer>;
  readonly #activeKeyId: string;
  readonly #legacyKey: Buffer | undefined;

  constructor(config: TokenEncryptionKeyring | Buffer) {
    if (Buffer.isBuffer(config)) {
      assertKey(config);
      const key = Buffer.from(config);
      this.#keys = new Map([["legacy", key]]);
      this.#activeKeyId = "legacy";
      this.#legacyKey = key;
      return;
    }

    if (!KEY_ID_PATTERN.test(config.activeKeyId) || !config.keys.has(config.activeKeyId)) {
      throw new RangeError("Active encryption key ID must identify a configured key");
    }
    if (config.legacyKey) {
      assertKey(config.legacyKey);
    }
    const copied = new Map<string, Buffer>();
    for (const [id, key] of config.keys) {
      if (!KEY_ID_PATTERN.test(id)) {
        throw new RangeError("Invalid encryption key ID");
      }
      assertKey(key);
      copied.set(id, Buffer.from(key));
    }
    this.#keys = copied;
    this.#activeKeyId = config.activeKeyId;
    this.#legacyKey = config.legacyKey ? Buffer.from(config.legacyKey) : undefined;
  }

  get activeKeyId(): string {
    return this.#activeKeyId;
  }

  encrypt(plaintext: string, context: string): string {
    const activeKey = this.#keys.get(this.#activeKeyId)!;
    return this.#encryptWithKey(plaintext, context, this.#activeKeyId, activeKey);
  }

  decrypt(payload: string, context: string): string {
    const parts = payload.split(".");
    if (parts[0] === LEGACY_VERSION && parts.length === 4) {
      if (!this.#legacyKey) {
        throw new TokenDecryptionError();
      }
      return this.#decryptParts(parts[1]!, parts[2]!, parts[3]!, this.#legacyKey, context);
    }
    if (parts[0] !== KEYED_VERSION || parts.length !== 5) {
      throw new TokenDecryptionError();
    }

    const keyId = parts[1]!;
    if (!KEY_ID_PATTERN.test(keyId)) {
      throw new TokenDecryptionError();
    }
    const key = this.#keys.get(keyId);
    if (!key) {
      throw new TokenDecryptionError();
    }
    return this.#decryptParts(parts[2]!, parts[3]!, parts[4]!, key, context, keyId);
  }

  /** True for legacy records or v2 records not encrypted by the active key. */
  needsRotation(payload: string): boolean {
    const parts = payload.split(".");
    if (parts[0] === LEGACY_VERSION && parts.length === 4) {
      return true;
    }
    if (parts[0] !== KEYED_VERSION || parts.length !== 5) {
      throw new TokenDecryptionError();
    }
    return parts[1] !== this.#activeKeyId;
  }

  /** Decrypts and re-encrypts without exposing plaintext to the caller. */
  reencrypt(payload: string, context: string): string {
    const plaintext = this.decrypt(payload, context);
    if (!this.needsRotation(payload)) {
      return payload;
    }
    return this.encrypt(plaintext, context);
  }

  #encryptWithKey(plaintext: string, context: string, keyId: string, key: Buffer): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(`${context}\u0000${KEYED_VERSION}\u0000${keyId}`, "utf8"));
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    return [
      KEYED_VERSION,
      keyId,
      iv.toString("base64url"),
      cipher.getAuthTag().toString("base64url"),
      ciphertext.toString("base64url"),
    ].join(".");
  }

  #decryptParts(
    ivPart: string,
    tagPart: string,
    dataPart: string,
    key: Buffer,
    context: string,
    keyId?: string,
  ): string {
    const iv = decodeSegment(ivPart);
    const tag = decodeSegment(tagPart);
    const data = decodeSegment(dataPart);
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
      throw new TokenDecryptionError();
    }
    try {
      const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
      const aad =
        keyId === undefined ? context : `${context}\u0000${KEYED_VERSION}\u0000${keyId}`;
      decipher.setAAD(Buffer.from(aad, "utf8"));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    } catch {
      throw new TokenDecryptionError();
    }
  }
}
