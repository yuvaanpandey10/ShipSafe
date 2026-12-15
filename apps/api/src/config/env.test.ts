import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./env.js";

const validKey = Buffer.alloc(32, 7).toString("base64");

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
    if (error instanceof ConfigError) return error;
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
  });

  it("decodes the encryption key to 32 bytes", () => {
    expect(loadConfig(valid).tokenEncryptionKey.length).toBe(32);
  });

  it("coerces PORT from a string", () => {
    expect(loadConfig({ ...valid, PORT: "8080" }).port).toBe(8080);
  });

  it("coerces TRUST_PROXY_HOPS from a string", () => {
    expect(loadConfig({ ...valid, TRUST_PROXY_HOPS: "1" }).trustProxyHops).toBe(1);
  });

  it.each(["-1", "1.5", "11", "invalid"])("rejects TRUST_PROXY_HOPS=%s", (hops) => {
    expect(failure({ ...valid, TRUST_PROXY_HOPS: hops }).problems.map((p) => p.name)).toContain(
      "TRUST_PROXY_HOPS",
    );
  });

  it.each(["0", "70000", "abc", "3000.5"])("rejects PORT=%s", (port) => {
    expect(failure({ ...valid, PORT: port }).problems.map((p) => p.name)).toContain("PORT");
  });

  it("names every missing required variable", () => {
    const names = failure({}).problems.map((p) => p.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "DATABASE_URL",
        "GITHUB_CLIENT_ID",
        "GITHUB_CLIENT_SECRET",
        "TOKEN_ENCRYPTION_KEY",
      ]),
    );
  });

  it("rejects empty GitHub credentials", () => {
    const names = failure({
      ...valid,
      GITHUB_CLIENT_ID: "",
      GITHUB_CLIENT_SECRET: "",
    }).problems.map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining(["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"]));
  });

  it("rejects an encryption key that is not 32 bytes", () => {
    const shortKey = Buffer.alloc(16, 1).toString("base64");
    const names = failure({ ...valid, TOKEN_ENCRYPTION_KEY: shortKey }).problems.map((p) => p.name);
    expect(names).toContain("TOKEN_ENCRYPTION_KEY");
  });

  it("rejects a DATABASE_URL that is not PostgreSQL", () => {
    const names = failure({ ...valid, DATABASE_URL: "mysql://u:p@h/db" }).problems.map(
      (p) => p.name,
    );
    expect(names).toContain("DATABASE_URL");
  });

  it("rejects an unknown NODE_ENV and an invalid base URL", () => {
    const names = failure({
      ...valid,
      NODE_ENV: "staging",
      API_BASE_URL: "not-a-url",
    }).problems.map((p) => p.name);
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

  it("never includes the offending values in the error", () => {
    const error = failure({
      ...valid,
      DATABASE_URL: "mysql://LEAKYPASSWORD@h/db",
      TOKEN_ENCRYPTION_KEY: "SECRETSHOULDNOTLEAK",
      NODE_ENV: "LEAKYENVVALUE",
    });
    const text = error.message + JSON.stringify(error.problems);
    expect(text).not.toContain("LEAKYPASSWORD");
    expect(text).not.toContain("SECRETSHOULDNOTLEAK");
    expect(text).not.toContain("LEAKYENVVALUE");
  });
});
