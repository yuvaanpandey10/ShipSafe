import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { SelectionRepository } from "../data/selection-repository.js";
import type { TokenRepository } from "../data/token-repository.js";
import type { UserProfile } from "../data/user-repository.js";
import type { GitHubClient } from "../integrations/github/github-client.js";
import { TokenCipher } from "../security/token-cipher.js";
import { tokenContext } from "./auth-service.js";
import { createCommitHistoryService } from "./commit-history-service.js";

const token = "gho_commit_history_test_token";
const cipher = new TokenCipher(randomBytes(32));
const user: UserProfile = {
  id: "user-1",
  githubId: 583231n,
  username: "octocat",
  avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
};
const repoId = 1296269n;
const branchHead = "f".repeat(40);

describe("commit history service", () => {
  it("returns the exact default-branch head separately from author-dated history", async () => {
    const encryptedToken = cipher.encrypt(token, tokenContext(user.githubId));
    const tokens: TokenRepository = {
      findEncryptedToken: () => Promise.resolve(encryptedToken),
    };
    const selections: SelectionRepository = {
      listSelectedIds: () => Promise.resolve(new Set([repoId])),
      save: () => Promise.resolve(),
    };
    const getBranchHead = vi.fn(() => Promise.resolve(branchHead));
    const github = {
      listRepositories: () =>
        Promise.resolve([
          {
            githubRepoId: repoId,
            fullName: "octocat/hello-world",
            defaultBranch: "main",
            canPush: true,
          },
        ]),
      getLatestReleaseTag: () => Promise.resolve("v1.0.0"),
      getBranchHead,
      getCommitHistory: () =>
        Promise.resolve({
          // The history is ordered by authoredAt, which is not a safe way to
          // identify the current branch head (authors can backdate commits).
          commits: [
            {
              sha: "a".repeat(40),
              message: "feat: older authored commit",
              authorName: "Octocat",
              authoredAt: "2026-01-01T00:00:00.000Z",
              htmlUrl: "https://github.com/octocat/hello-world/commit/" + "a".repeat(40),
            },
            {
              sha: "b".repeat(40),
              message: "fix: newest authored commit",
              authorName: "Octocat",
              authoredAt: "2026-12-01T00:00:00.000Z",
              htmlUrl: "https://github.com/octocat/hello-world/commit/" + "b".repeat(40),
            },
          ],
          totalCommits: 2,
          truncated: false,
        }),
    } as unknown as GitHubClient;
    const service = createCommitHistoryService({
      tokens,
      selections,
      cipher,
      githubFor: () => github,
    });

    const result = await service.analyze(user, repoId);

    expect(result.latestCommitSha).toBe(branchHead);
    expect(getBranchHead).toHaveBeenCalledWith("octocat", "hello-world", "main");
    expect(result.commits).toHaveLength(2);
  });
});
