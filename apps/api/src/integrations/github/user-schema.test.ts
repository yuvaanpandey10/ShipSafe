import { describe, expect, it } from "vitest";
import { githubUserSchema } from "./user-schema.js";

const valid = {
  id: 583231,
  login: "octocat",
  avatar_url: "https://avatars.githubusercontent.com/u/583231?v=4",
};

describe("githubUserSchema", () => {
  it("accepts a normal GitHub user and ignores extra fields", () => {
    expect(githubUserSchema.safeParse({ ...valid, site_admin: false }).success).toBe(true);
  });

  it.each([
    ["an http URL", "http://avatars.githubusercontent.com/u/1"],
    ["a javascript URL", "javascript:alert(1)"],
    ["a data URL", "data:image/png;base64,AAAA"],
    ["a relative path", "/avatar.png"],
    ["an empty string", ""],
  ])("rejects %s as avatar_url", (_name, avatar) => {
    expect(githubUserSchema.safeParse({ ...valid, avatar_url: avatar }).success).toBe(false);
  });

  it("rejects a non-positive id and an empty login", () => {
    expect(githubUserSchema.safeParse({ ...valid, id: 0 }).success).toBe(false);
    expect(githubUserSchema.safeParse({ ...valid, login: "" }).success).toBe(false);
  });
});
