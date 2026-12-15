import { describe, expect, it } from "vitest";
import { generateOAuthState, statesMatch } from "./oauth-state.js";

describe("oauth state", () => {
  it("generates long, unique, url-safe values", () => {
    const a = generateOAuthState();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateOAuthState()).not.toBe(a);
  });

  it("matches only identical values", () => {
    const state = generateOAuthState();
    expect(statesMatch(state, state)).toBe(true);
    expect(statesMatch(state, `${state}x`)).toBe(false);
    expect(statesMatch(state, generateOAuthState())).toBe(false);
  });

  it("never matches a missing or empty expected state", () => {
    expect(statesMatch(undefined, "anything")).toBe(false);
    expect(statesMatch("", "")).toBe(false);
  });
});
