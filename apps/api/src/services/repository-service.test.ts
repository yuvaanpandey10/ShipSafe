import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { SaveSelectionInput, SelectionRepository } from "../data/selection-repository.js";
import type { UserProfile } from "../data/user-repository.js";
import { GitHubApiError, type GitHubRepository } from "../integrations/github/github-client.js";
import { TokenCipher } from "../security/token-cipher.js";
import { tokenContext } from "./auth-service.js";
import { RepositoryServiceError, createRepositoryService } from "./repository-service.js";

const TOKEN = "gho_service_test_token";
const cipher = new TokenCipher(randomBytes(32));

const user: UserProfile = {
  id: "user-1",
  githubId: 583231n,
  username: "octocat",
  avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
};

function repo(id: bigint, fullName: string, canPush = true): GitHubRepository {
  return { githubRepoId: id, fullName, defaultBranch: "main", canPush };
}

interface SetupOptions {
  readonly encryptedToken?: string | null;
  readonly github?: () => Promise<GitHubRepository[]>;
  readonly selectedIds?: bigint[];
}

function setup(options: SetupOptions = {}) {
  const tokensUsed: string[] = [];
  const saved: SaveSelectionInput[] = [];
  const encrypted =
    options.encryptedToken === undefined
      ? cipher.encrypt(TOKEN, tokenContext(user.githubId))
      : options.encryptedToken;
  const selections: SelectionRepository = {
    listSelectedIds: () => Promise.resolve(new Set(options.selectedIds ?? [])),
    save: (input) => {
      saved.push(input);
      return Promise.resolve();
    },
  };
  const service = createRepositoryService({
    tokens: { findEncryptedToken: () => Promise.resolve(encrypted) },
    selections,
    cipher,
    githubFor: (accessToken) => {
      tokensUsed.push(accessToken);
      return { listRepositories: options.github ?? (() => Promise.resolve([])) };
    },
  });
  return { service, tokensUsed, saved };
}

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("Expected a failure");
}

describe("repository service: list", () => {
  it("decrypts the token, lists pushable repositories and flags the selected ones", async () => {
    const { service, tokensUsed } = setup({
      github: () =>
        Promise.resolve([
          repo(1n, "octocat/app"),
          repo(2n, "octocat/lib"),
          repo(3n, "someone/read-only", false),
        ]),
      selectedIds: [1n],
    });

    const result = await service.list(user, undefined);

    expect(tokensUsed).toEqual([TOKEN]);
    expect(result).toEqual([
      { githubRepoId: 1n, fullName: "octocat/app", defaultBranch: "main", selected: true },
      { githubRepoId: 2n, fullName: "octocat/lib", defaultBranch: "main", selected: false },
    ]);
  });

  it("filters by the search query", async () => {
    const { service } = setup({
      github: () => Promise.resolve([repo(1n, "octocat/app"), repo(2n, "octocat/lib")]),
    });

    const result = await service.list(user, "LIB");

    expect(result.map((r) => r.fullName)).toEqual(["octocat/lib"]);
  });

  it("returns an empty list when the user has no pushable repositories", async () => {
    const { service } = setup({ github: () => Promise.resolve([repo(1n, "a/b", false)]) });

    expect(await service.list(user, undefined)).toEqual([]);
  });

  it("asks the user to sign in again when no token is stored", async () => {
    const { service, tokensUsed } = setup({ encryptedToken: null });

    const failure = await failureOf(service.list(user, undefined));

    expect(failure).toBeInstanceOf(RepositoryServiceError);
    expect(failure).toMatchObject({ code: "sign_in_required" });
    expect(tokensUsed).toEqual([]);
  });

  it("asks the user to sign in again when the token was encrypted for another user", async () => {
    const { service, tokensUsed } = setup({ encryptedToken: cipher.encrypt(TOKEN, "user:999") });

    const failure = await failureOf(service.list(user, undefined));

    expect(failure).toMatchObject({ code: "sign_in_required" });
    expect(tokensUsed).toEqual([]);
  });

  it("lets a GitHub failure through unchanged", async () => {
    const { service } = setup({
      github: () => Promise.reject(new GitHubApiError("token_revoked")),
    });

    const failure = await failureOf(service.list(user, undefined));

    expect(failure).toBeInstanceOf(GitHubApiError);
    expect(failure).toMatchObject({ code: "token_revoked" });
  });

  it("never puts the token in an error message", async () => {
    const { service } = setup({ encryptedToken: null });

    const failure = await failureOf(service.list(user, undefined));

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe("Repository request failed: sign_in_required");
    expect((failure as Error).message).not.toContain(TOKEN);
  });
});

describe("repository service: select", () => {
  it("saves the name and branch from GitHub and returns the item as selected", async () => {
    const { service, saved } = setup({ github: () => Promise.resolve([repo(1n, "octocat/app")]) });

    const result = await service.select(user, 1n);

    expect(saved).toEqual([
      { ownerUserId: "user-1", githubRepoId: 1n, fullName: "octocat/app", defaultBranch: "main" },
    ]);
    expect(result).toEqual({
      githubRepoId: 1n,
      fullName: "octocat/app",
      defaultBranch: "main",
      selected: true,
    });
  });

  it("rejects a repository that is not in the user's list and saves nothing", async () => {
    const { service, saved } = setup({ github: () => Promise.resolve([repo(1n, "octocat/app")]) });

    const failure = await failureOf(service.select(user, 42n));

    expect(failure).toMatchObject({ code: "repository_not_found" });
    expect(saved).toEqual([]);
  });

  it("rejects a repository without push access with the same answer", async () => {
    const { service, saved } = setup({
      github: () => Promise.resolve([repo(1n, "someone/read-only", false)]),
    });

    const failure = await failureOf(service.select(user, 1n));

    expect(failure).toMatchObject({ code: "repository_not_found" });
    expect(saved).toEqual([]);
  });

  it("saves nothing when GitHub fails", async () => {
    const { service, saved } = setup({
      github: () => Promise.reject(new GitHubApiError("github_unavailable")),
    });

    const failure = await failureOf(service.select(user, 1n));

    expect(failure).toMatchObject({ code: "github_unavailable" });
    expect(saved).toEqual([]);
  });

  it("asks the user to sign in again when the token cannot be used", async () => {
    const { service, saved } = setup({ encryptedToken: null });

    const failure = await failureOf(service.select(user, 1n));

    expect(failure).toMatchObject({ code: "sign_in_required" });
    expect(saved).toEqual([]);
  });
});
