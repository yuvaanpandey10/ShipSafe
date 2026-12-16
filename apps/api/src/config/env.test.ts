import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./env.js";

const validKey = Buffer.alloc(32, 7).toString("base64");
const secondKey = Buffer.alloc(32, 8).toString("base64");

const valid = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
  GITHUB_CLIENT_ID: "test-client-id",
  GITHUB_CLIENT_SECRET: "test-client-secret",
  TOKEN_ENCRYPTION_KEY: validKey,
};

function failure(env: Record<string, string | undefined>): ConfigError {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected loadConfig to throw");
}

describe("loadConfig", () => {
  it("accepts a valid environment and applies defaults", () => {
    const config = loadConfig(valid);
    expect(config.nodeEnv).toBe("development");
    expect(config.port).toBe(3000);
    expect(config.trustProxyHops).toBe(0);
    expect(config.apiBaseUrl).toBe("http://localhost:3000");
    expect(config.webBaseUrl).toBe("http://localhost:5173");
    expect(config.github.clientId).toBe("test-client-id");
    expect(config.github.callbackUrl).toBe("http://localhost:3000/auth/github/callback");
    expect(config.tokenEncryption.activeKeyId).toBe("legacy");
    expect(config.tokenEncryption.keys.get("legacy")?.length).toBe(32);
  });

  it("accepts a bounded keyring and selected active key", () => {
    const config = loadConfig({
      ...valid,
      TOKEN_ENCRYPTION_KEYS: JSON.stringify([
        { id: "legacy", key: validKey },
        { id: "next-2026", key: secondKey },
      ]),
      TOKEN_ENCRYPTION_ACTIVE_KEY_ID: "next-2026",
    });
    expect(config.tokenEncryption.activeKeyId).toBe("next-2026");
    expect(config.tokenEncryption.keys.size).toBe(2);
  });

  it("allows the legacy v1 key to be retired after a keyring migration", () => {
    const withoutLegacy: Record<string, string | undefined> = { ...valid };
    delete withoutLegacy.TOKEN_ENCRYPTION_KEY;
    const config = loadConfig({
      ...withoutLegacy,
      TOKEN_ENCRYPTION_KEYS: JSON.stringify([{ id: "active", key: secondKey }]),
      TOKEN_ENCRYPTION_ACTIVE_KEY_ID: "active",
    });
    expect(config.tokenEncryption.activeKeyId).toBe("active");
    expect(config.tokenEncryption.legacyKey).toBeUndefined();
  });

  it("rejects a keyring without an active key ID", () => {
    const names = failure({
      ...valid,
      TOKEN_ENCRYPTION_KEYS: JSON.stringify([{ id: "next", key: secondKey }]),
    }).problems.map((problem) => problem.name);
    expect(names).toContain("TOKEN_ENCRYPTION_ACTIVE_KEY_ID");
  });

  it("rejects an active ID not present in the keyring", () => {
    const names = failure({
      ...valid,
      TOKEN_ENCRYPTION_KEYS: JSON.stringify([{ id: "next", key: secondKey }]),
      TOKEN_ENCRYPTION_ACTIVE_KEY_ID: "missing",
    }).problems.map((problem) => problem.name);
    expect(names).toContain("TOKEN_ENCRYPTION_ACTIVE_KEY_ID");
  });

  it("rejects malformed keyring JSON", () => {
    const names = failure({
      ...valid,
      TOKEN_ENCRYPTION_KEYS: "not-json",
      TOKEN_ENCRYPTION_ACTIVE_KEY_ID: "next",
    }).problems.map((problem) => problem.name);
    expect(names).toContain("TOKEN_ENCRYPTION_KEYS");
  });

  it("rejects duplicate IDs and malformed key material", () => {
    const duplicates = [
      { id: "same", key: validKey },
      { id: "same", key: secondKey },
    ];
    const duplicateNames = failure({
      ...valid,
      TOKEN_ENCRYPTION_KEYS: JSON.stringify(duplicates),
      TOKEN_ENCRYPTION_ACTIVE_KEY_ID: "same",
    }).problems.map((problem) => problem.name);
    expect(duplicateNames).toContain("TOKEN_ENCRYPTION_KEYS");

    const invalid = [{ id: "next", key: "short" }];
    const invalidNames = failure({
      ...valid,
      TOKEN_ENCRYPTION_KEYS: JSON.stringify(invalid),
      TOKEN_ENCRYPTION_ACTIVE_KEY_ID: "next",
    }).problems.map((problem) => problem.name);
    expect(invalidNames).toContain("TOKEN_ENCRYPTION_KEYS");
  });

  it("rejects more than eight keys", () => {
    const keys = Array.from({ length: 9 }, (_, index) => ({
      id: `key${index}`,
      key: validKey,
    }));
    const names = failure({
      ...valid,
      TOKEN_ENCRYPTION_KEYS: JSON.stringify(keys),
      TOKEN_ENCRYPTION_ACTIVE_KEY_ID: "key0",
    }).problems.map((problem) => problem.name);
    expect(names).toContain("TOKEN_ENCRYPTION_KEYS");
  });

  it("coerces PORT and TRUST_PROXY_HOPS from strings", () => {
    expect(loadConfig({ ...valid, PORT: "8080" }).port).toBe(8080);
    expect(loadConfig({ ...valid, TRUST_PROXY_HOPS: "1" }).trustProxyHops).toBe(1);
  });

  it.each(["-1", "1.5", "11", "invalid"])(
    "rejects TRUST_PROXY_HOPS=%s",
    (hops) => {
      const names = failure({ ...valid, TRUST_PROXY_HOPS: hops }).problems.map(
        (problem) => problem.name,
      );
      expect(names).toContain("TRUST_PROXY_HOPS");
    },
  );

  it.each(["0", "70000", "abc", "3000.5"])("rejects PORT=%s", (port) => {
    const names = failure({ ...valid, PORT: port }).problems.map((problem) => problem.name);
    expect(names).toContain("PORT");
  });

  it("names every missing required variable", () => {
    const names = failure({}).problems.map((problem) => problem.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "DATABASE_URL",
        "GITHUB_CLIENT_ID",
        "GITHUB_CLIENT_SECRET",
        "TOKEN_ENCRYPTION_KEY",
      ]),
    );
  });

  it("rejects empty GitHub credentials and invalid encryption key lengths", () => {
    const names = failure({
      ...valid,
      GITHUB_CLIENT_ID: "",
      GITHUB_CLIENT_SECRET: "",
      TOKEN_ENCRYPTION_KEY: Buffer.alloc(16, 1).toString("base64"),
    }).problems.map((problem) => problem.name);
    expect(names).toEqual(
      expect.arrayContaining(["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "TOKEN_ENCRYPTION_KEY"]),
    );
  });

  it("rejects a non-PostgreSQL DATABASE_URL", () => {
    const names = failure({ ...valid, DATABASE_URL: "mysql://u:p@h/db" }).problems.map(
      (problem) => problem.name,
    );
    expect(names).toContain("DATABASE_URL");
  });

  it("rejects an unknown NODE_ENV and an invalid base URL", () => {
    const names = failure({
      ...valid,
      NODE_ENV: "staging",
      API_BASE_URL: "not-a-url",
    }).problems.map((problem) => problem.name);
    expect(names).toEqual(expect.arrayContaining(["NODE_ENV", "API_BASE_URL"]));
  });

  it("normalizes base URLs to their origin", () => {
    const config = loadConfig({
      ...valid,
      API_BASE_URL: "https://api.example.com/some/path/",
      WEB_BASE_URL: "https://app.example.com/",
    });
    expect(config.apiBaseUrl).toBe("https://api.example.com");
    expect(config.webBaseUrl).toBe("https://app.example.com");
    expect(config.github.callbackUrl).toBe("https://api.example.com/auth/github/callback");
  });

  it("never includes offending values in configuration errors", () => {
    const error = failure({
      ...valid,
      DATABASE_URL: "mysql://LEAKYPASSWORD@h/db",
      TOKEN_ENCRYPTION_KEY: "SECRETSHOULDNOTLEAK",
      NODE_ENV: "LEAKYENVVALUE",
    });
    const message = error.message + JSON.stringify(error.problems);
    expect(message).not.toContain("LEAKYPASSWORD");
    expect(message).not.toContain("SECRETSHOULDNOTLEAK");
    expect(message).not.toContain("LEAKYENVVALUE");
  });
});
