import { describe, expect, it } from "vitest";
import { GitHubReadCache, githubTokenFingerprint } from "./github-read-cache.js";

describe("GitHubReadCache", () => {
  it("returns cached values before expiry", () => {
    let now = 100;
    const cache = new GitHubReadCache<string>({ ttlMs: 30, now: () => now });

    cache.set("key", "value");
    expect(cache.get("key")).toBe("value");

    now = 129;
    expect(cache.get("key")).toBe("value");
  });

  it("expires entries at the TTL boundary", () => {
    let now = 100;
    const cache = new GitHubReadCache<string>({ ttlMs: 30, now: () => now });

    cache.set("key", "value");
    now = 130;

    expect(cache.get("key")).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it("evicts the least recently used entry at capacity", () => {
    const cache = new GitHubReadCache<string>({ maxEntries: 2 });

    cache.set("first", "one");
    cache.set("second", "two");
    cache.get("first");
    cache.set("third", "three");

    expect(cache.get("first")).toBe("one");
    expect(cache.get("second")).toBeUndefined();
    expect(cache.get("third")).toBe("three");
    expect(cache.size).toBe(2);
  });

  it("isolates different authenticated identities", () => {
    const first = githubTokenFingerprint("token-one");
    const second = githubTokenFingerprint("token-two");
    const cache = new GitHubReadCache<string>();

    cache.set(first, "first user's data");
    cache.set(second, "second user's data");

    expect(first).not.toBe(second);
    expect(cache.get(first)).toBe("first user's data");
    expect(cache.get(second)).toBe("second user's data");
    expect(first).not.toContain("token-one");
  });

  it("supports explicit invalidation", () => {
    const cache = new GitHubReadCache<string>();

    cache.set("key", "value");
    cache.delete("key");

    expect(cache.get("key")).toBeUndefined();

    cache.set("another", "value");
    cache.clear();

    expect(cache.size).toBe(0);
  });

  it("rejects invalid cache limits", () => {
    expect(() => new GitHubReadCache({ ttlMs: 0 })).toThrow(RangeError);
    expect(() => new GitHubReadCache({ maxEntries: 0 })).toThrow(RangeError);
  });
});
