import { describe, expect, it, vi } from "vitest";
import type { ReleaseRecord } from "../data/release-repository.js";
import type { UserProfile } from "../data/user-repository.js";
import type { GitHubClient, GitHubReleaseSnapshot } from "../integrations/github/github-client.js";
import type { ReadinessService, ReadinessResult } from "./readiness-service.js";
import type { ReleaseService } from "./release-service.js";
import {
  PublishReleaseServiceError,
  createPublishReleaseService,
} from "./publish-release-service.js";

const user: UserProfile = {
  id: "user-1",
  githubId: 123n,
  username: "octocat",
  avatarUrl: "https://example.test/avatar.png",
};
const commitSha = "a".repeat(40);
const warning = "manual-review";

function release(overrides: Partial<ReleaseRecord> = {}): ReleaseRecord {
  return {
    id: "release-1",
    ownerUserId: user.id,
    repositoryId: "repository-1",
    idempotencyKey: "key-1",
    status: "REVIEW",
    releaseBranch: "main",
    targetCommitSha: commitSha,
    version: "1.2.3",
    tag: "v1.2.3",
    changelog: "## Changes\n\n- A feature",
    readinessSnapshot: {},
    confirmedAt: null,
    tagCreatedAt: null,
    publishedAt: null,
    failureStage: null,
    failureCode: null,
    createdAt: new Date("2026-12-16T00:00:00.000Z"),
    updatedAt: new Date("2026-12-16T00:00:00.000Z"),
    repository: { githubRepoId: 456n, fullName: "octocat/example" },
    ...overrides,
  } as ReleaseRecord;
}

function setup(
  options: {
    initial?: Partial<ReleaseRecord>;
    warnings?: readonly string[];
    canPublish?: boolean;
    branchHead?: string;
    existingTag?: string | null;
    existingRelease?: GitHubReleaseSnapshot | null;
    createReleaseFailsOnce?: boolean;
  } = {},
) {
  let current = release(options.initial);
  let tagCommit = options.existingTag ?? null;
  let remoteRelease = options.existingRelease ?? null;
  let releaseFailure = options.createReleaseFailsOnce ?? false;

  const readinessResult: ReadinessResult = {
    repository: {
      githubRepoId: 456n,
      fullName: "octocat/example",
      defaultBranch: "main",
    },
    checks: [],
    summary: {
      canPublish: options.canPublish ?? true,
      blockingFailures: options.canPublish === false ? ["ci-failed"] : [],
      acknowledgmentRequiredWarnings: options.warnings ?? [],
      requiresAcknowledgment: (options.warnings?.length ?? 0) > 0,
    },
  };
  const readiness = {
    get: vi.fn(),
    recheck: vi.fn(async () => readinessResult),
  } as unknown as ReadinessService;

  const published: GitHubReleaseSnapshot = {
    id: 777,
    tagName: "v1.2.3",
    name: "v1.2.3",
    body: current.changelog,
    draft: false,
    prerelease: false,
  };
  const github = {
    getBranchHead: vi.fn(async () => options.branchHead ?? commitSha),
    getTagCommit: vi.fn(async () => tagCommit),
    createAnnotatedTag: vi.fn(
      async (_owner: string, _repo: string, _tag: string, _message: string, target: string) => {
        tagCommit = target;
      },
    ),
    getReleaseByTag: vi.fn(async () => remoteRelease),
    createRelease: vi.fn(async () => {
      if (releaseFailure) {
        releaseFailure = false;
        remoteRelease = published;
        throw new Error("response lost");
      }
      remoteRelease = published;
      return published;
    }),
  } as unknown as GitHubClient;

  const releaseService: ReleaseService = {
    createDraft: vi.fn(),
    get: vi.fn(async () => current),
    list: vi.fn(async () => ({ releases: [], hasMore: false, nextCursor: null })),
    deleteDraft: vi.fn(async () => undefined),
    deleteAllDrafts: vi.fn(async () => 0),
    archivePublished: vi.fn(async () => undefined),
    restorePublished: vi.fn(async () => undefined),
    deleteHistoryRecord: vi.fn(async () => undefined),
    clearEligibleHistory: vi.fn(async () => 0),
    transition: vi.fn(async (_profile, _id, nextStatus, failure) => {
      current = {
        ...current,
        status: nextStatus,
        tagCreatedAt: nextStatus === "TAG_CREATED" ? new Date() : current.tagCreatedAt,
        publishedAt: nextStatus === "PUBLISHED" ? new Date() : current.publishedAt,
        failureStage: nextStatus === "FAILED" ? (failure?.stage ?? null) : null,
        failureCode: nextStatus === "FAILED" ? (failure?.code ?? null) : null,
      } as ReleaseRecord;
      return current;
    }),
  };

  const service = createPublishReleaseService({
    releases: releaseService,
    readiness,
    tokens: { findEncryptedToken: vi.fn(async () => "encrypted") },
    selections: {
      listSelectedIds: vi.fn(async () => new Set([456n])),
      save: vi.fn(async () => undefined),
    },
    cipher: { decrypt: vi.fn(() => "access-token") },
    githubFor: vi.fn(() => github),
  });

  return { service, github, releaseService, readiness, getRelease: () => current };
}

describe("guided publish service", () => {
  it("requires explicit confirmation before any provider write", async () => {
    const { service, github } = setup();

    await expect(
      service.publish(user, "release-1", { confirmed: false, acknowledgedWarningIds: [] }),
    ).rejects.toMatchObject<Partial<PublishReleaseServiceError>>({
      code: "confirmation_required",
    });
    expect(github.createAnnotatedTag).not.toHaveBeenCalled();
    expect(github.createRelease).not.toHaveBeenCalled();
  });

  it("revalidates, creates an annotated tag and release, then marks the record published", async () => {
    const { service, github, releaseService, readiness, getRelease } = setup();

    const result = await service.publish(user, "release-1", {
      confirmed: true,
      acknowledgedWarningIds: [],
    });

    expect(result.status).toBe("PUBLISHED");
    expect(getRelease().status).toBe("PUBLISHED");
    expect(github.createAnnotatedTag).toHaveBeenCalledOnce();
    expect(github.createRelease).toHaveBeenCalledWith("octocat", "example", {
      tag: "v1.2.3",
      name: "v1.2.3",
      body: "## Changes\n\n- A feature",
    });
    expect(readiness.recheck).toHaveBeenCalledTimes(3);
    expect(releaseService.transition).toHaveBeenCalledWith(
      user,
      "release-1",
      "PUBLISHING",
      undefined,
    );
  });

  it("requires every current acknowledgment warning before creating a tag", async () => {
    const { service, github } = setup({ warnings: [warning] });

    await expect(
      service.publish(user, "release-1", { confirmed: true, acknowledgedWarningIds: [] }),
    ).rejects.toMatchObject<Partial<PublishReleaseServiceError>>({
      code: "acknowledgment_required",
      details: [warning],
    });
    expect(github.createAnnotatedTag).not.toHaveBeenCalled();
    expect(github.createRelease).not.toHaveBeenCalled();
  });

  it("blocks when the saved release branch no longer points at the reviewed commit", async () => {
    const { service, github, releaseService } = setup({ branchHead: "b".repeat(40) });

    await expect(
      service.publish(user, "release-1", { confirmed: true, acknowledgedWarningIds: [] }),
    ).rejects.toMatchObject<Partial<PublishReleaseServiceError>>({ code: "branch_moved" });
    expect(github.createAnnotatedTag).not.toHaveBeenCalled();
    expect(github.createRelease).not.toHaveBeenCalled();
    expect(releaseService.transition).toHaveBeenCalledWith(user, "release-1", "BLOCKED", undefined);
  });

  it("recovers a matching tag after a failed DB checkpoint and creates only the release", async () => {
    const { service, github } = setup({
      initial: { status: "FAILED", tagCreatedAt: null },
      existingTag: commitSha,
    });

    const result = await service.publish(user, "release-1", {
      confirmed: true,
      acknowledgedWarningIds: [],
    });

    expect(result.status).toBe("PUBLISHED");
    expect(github.createAnnotatedTag).not.toHaveBeenCalled();
    expect(github.createRelease).toHaveBeenCalledOnce();
  });

  it("recovers when GitHub created the release but the response was lost", async () => {
    const { service, github } = setup({ createReleaseFailsOnce: true });

    const result = await service.publish(user, "release-1", {
      confirmed: true,
      acknowledgedWarningIds: [],
    });

    expect(result.status).toBe("PUBLISHED");
    expect(github.createRelease).toHaveBeenCalledOnce();
  });

  it("never retargets a conflicting existing tag", async () => {
    const { service, github } = setup({ existingTag: "b".repeat(40) });

    await expect(
      service.publish(user, "release-1", { confirmed: true, acknowledgedWarningIds: [] }),
    ).rejects.toMatchObject<Partial<PublishReleaseServiceError>>({ code: "tag_conflict" });
    expect(github.createAnnotatedTag).not.toHaveBeenCalled();
    expect(github.createRelease).not.toHaveBeenCalled();
  });

  it("records a tag-stage failure when GitHub cannot create the tag", async () => {
    const { service, github, getRelease } = setup();
    vi.mocked(github.createAnnotatedTag).mockRejectedValueOnce(new Error("provider unavailable"));

    await expect(
      service.publish(user, "release-1", { confirmed: true, acknowledgedWarningIds: [] }),
    ).rejects.toThrow("provider unavailable");

    expect(getRelease().status).toBe("FAILED");
    expect(getRelease().failureStage).toBe("tag");
    expect(getRelease().failureCode).toBe("tag_creation_failed");
    expect(github.createRelease).not.toHaveBeenCalled();
  });

  it("refuses to overwrite a conflicting GitHub Release and records a release-stage failure", async () => {
    const { service, github, getRelease } = setup({
      existingRelease: {
        id: 888,
        tagName: "v1.2.3",
        name: "manually published release",
        body: "Different notes",
        draft: false,
        prerelease: false,
      },
    });

    await expect(
      service.publish(user, "release-1", { confirmed: true, acknowledgedWarningIds: [] }),
    ).rejects.toMatchObject<Partial<PublishReleaseServiceError>>({ code: "release_conflict" });

    expect(github.createRelease).not.toHaveBeenCalled();
    expect(getRelease().status).toBe("FAILED");
    expect(getRelease().failureStage).toBe("release");
    expect(getRelease().failureCode).toBe("release_conflict");
  });

  it("returns an already-published release without repeating GitHub writes", async () => {
    const { service, github, readiness } = setup({
      initial: { status: "PUBLISHED" },
    });

    const result = await service.publish(user, "release-1", {
      confirmed: true,
      acknowledgedWarningIds: [],
    });

    expect(result.status).toBe("PUBLISHED");
    expect(github.getTagCommit).not.toHaveBeenCalled();
    expect(github.createAnnotatedTag).not.toHaveBeenCalled();
    expect(github.createRelease).not.toHaveBeenCalled();
    expect(readiness.recheck).not.toHaveBeenCalled();
  });
});
