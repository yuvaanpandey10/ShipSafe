import { z } from "zod";
import type { TokenEncryptionKeyring } from "../security/token-cipher.js";

// 32 bytes encoded as canonical base64 is exactly 44 characters ending in "=".
const BASE64_32_BYTES = /^[A-Za-z0-9+/]{43}=$/;
const KEY_ID = /^[A-Za-z0-9_-]{1,32}$/;

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  // Trust only the explicitly configured number of reverse-proxy hops.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, "must be a postgresql:// connection string"),
  API_BASE_URL: z
    .url()
    .default("http://localhost:3000")
    .transform((value) => new URL(value).origin),
  WEB_BASE_URL: z
    .url()
    .default("http://localhost:5173")
    .transform((value) => new URL(value).origin),
  GITHUB_CLIENT_ID: z.string().min(1, "must not be empty"),
  GITHUB_CLIENT_SECRET: z.string().min(1, "must not be empty"),
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .regex(BASE64_32_BYTES, "must be 32 random bytes, base64-encoded (44 characters)")
    .optional(),
  TOKEN_ENCRYPTION_KEYS: z.string().optional(),
  TOKEN_ENCRYPTION_ACTIVE_KEY_ID: z.string().optional(),
});

export interface Config {
  readonly nodeEnv: "development" | "test" | "production";
  readonly port: number;
  readonly trustProxyHops: number;
  readonly databaseUrl: string;
  readonly apiBaseUrl: string;
  readonly webBaseUrl: string;
  readonly github: {
    readonly clientId: string;
    readonly clientSecret: string;
    readonly callbackUrl: string;
  };
  readonly tokenEncryption: TokenEncryptionKeyring;
}

export interface ConfigProblem {
  readonly name: string;
  readonly message: string;
}

/** Lists which variables are wrong. It never contains their values. */
export class ConfigError extends Error {
  readonly problems: readonly ConfigProblem[];

  constructor(problems: readonly ConfigProblem[]) {
    super(`Invalid configuration: ${problems.map((problem) => problem.name).join(", ")}`);
    this.name = "ConfigError";
    this.problems = problems;
  }
}

function decodeKey(value: string): Buffer | undefined {
  if (!BASE64_32_BYTES.test(value)) {
    return undefined;
  }
  const key = Buffer.from(value, "base64");
  return key.length === 32 && key.toString("base64") === value ? key : undefined;
}

function parseKeyring(
  serialized: string | undefined,
  activeKeyId: string | undefined,
  legacyKey: Buffer | undefined,
): TokenEncryptionKeyring {
  if (serialized === undefined && activeKeyId === undefined) {
    if (!legacyKey) {
      throw new ConfigError([
        {
          name: "TOKEN_ENCRYPTION_KEY",
          message: "is required when no keyring is configured",
        },
      ]);
    }
    return {
      activeKeyId: "legacy",
      keys: new Map([["legacy", legacyKey]]),
      legacyKey,
    };
  }
  if (serialized === undefined || activeKeyId === undefined || !KEY_ID.test(activeKeyId)) {
    throw new ConfigError([
      {
        name: "TOKEN_ENCRYPTION_ACTIVE_KEY_ID",
        message: "must identify a key in TOKEN_ENCRYPTION_KEYS",
      },
    ]);
  }

  let entries: unknown;
  try {
    entries = JSON.parse(serialized) as unknown;
  } catch {
    throw new ConfigError([
      {
        name: "TOKEN_ENCRYPTION_KEYS",
        message: "must be a JSON array of key entries",
      },
    ]);
  }
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > 8) {
    throw new ConfigError([
      {
        name: "TOKEN_ENCRYPTION_KEYS",
        message: "must contain between 1 and 8 keys",
      },
    ]);
  }

  const keys = new Map<string, Buffer>();
  for (const entry of entries) {
    if (
      typeof entry !== "object" ||
      entry === null ||
      !("id" in entry) ||
      !("key" in entry) ||
      typeof entry.id !== "string" ||
      typeof entry.key !== "string" ||
      !KEY_ID.test(entry.id) ||
      keys.has(entry.id)
    ) {
      throw new ConfigError([
        {
          name: "TOKEN_ENCRYPTION_KEYS",
          message: "contains an invalid or duplicate key entry",
        },
      ]);
    }
    const key = decodeKey(entry.key);
    if (!key) {
      throw new ConfigError([
        {
          name: "TOKEN_ENCRYPTION_KEYS",
          message: "each key must encode exactly 32 bytes",
        },
      ]);
    }
    keys.set(entry.id, key);
  }
  if (!keys.has(activeKeyId)) {
    throw new ConfigError([
      {
        name: "TOKEN_ENCRYPTION_ACTIVE_KEY_ID",
        message: "must identify a key in TOKEN_ENCRYPTION_KEYS",
      },
    ]);
  }
  return legacyKey ? { activeKeyId, keys, legacyKey } : { activeKeyId, keys };
}

export function loadConfig(source: Record<string, string | undefined> = process.env): Config {
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => ({
      name: issue.path.length > 0 ? issue.path.map(String).join(".") : "(config)",
      message: issue.message,
    }));
    if (source.TOKEN_ENCRYPTION_KEY === undefined && source.TOKEN_ENCRYPTION_KEYS === undefined) {
      problems.push({
        name: "TOKEN_ENCRYPTION_KEY",
        message: "is required when no keyring is configured",
      });
    }
    throw new ConfigError(problems);
  }

  const env = result.data;
  const legacyKey =
    env.TOKEN_ENCRYPTION_KEY === undefined ? undefined : decodeKey(env.TOKEN_ENCRYPTION_KEY);
  if (env.TOKEN_ENCRYPTION_KEY !== undefined && !legacyKey) {
    throw new ConfigError([
      {
        name: "TOKEN_ENCRYPTION_KEY",
        message: "must encode exactly 32 bytes",
      },
    ]);
  }
  const tokenEncryption = parseKeyring(
    env.TOKEN_ENCRYPTION_KEYS,
    env.TOKEN_ENCRYPTION_ACTIVE_KEY_ID,
    legacyKey,
  );

  return {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    trustProxyHops: env.TRUST_PROXY_HOPS,
    databaseUrl: env.DATABASE_URL,
    apiBaseUrl: env.API_BASE_URL,
    webBaseUrl: env.WEB_BASE_URL,
    github: {
      clientId: env.GITHUB_CLIENT_ID,
      clientSecret: env.GITHUB_CLIENT_SECRET,
      callbackUrl: new URL("/auth/github/callback", env.API_BASE_URL).toString(),
    },
    tokenEncryption,
  };
}
