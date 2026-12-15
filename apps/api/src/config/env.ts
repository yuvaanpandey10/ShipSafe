import { z } from "zod";

// 32 bytes encoded as base64 is exactly 44 characters ending in a single "=".
const BASE64_32_BYTES = /^[A-Za-z0-9+/]{43}=$/;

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
    .regex(BASE64_32_BYTES, "must be 32 random bytes, base64-encoded (44 characters)"),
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
  readonly tokenEncryptionKey: Buffer;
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

export function loadConfig(source: Record<string, string | undefined> = process.env): Config {
  const result = schema.safeParse(source);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => ({
        name: issue.path.length > 0 ? issue.path.map(String).join(".") : "(config)",
        message: issue.message,
      })),
    );
  }
  const env = result.data;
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
    tokenEncryptionKey: Buffer.from(env.TOKEN_ENCRYPTION_KEY, "base64"),
  };
}
