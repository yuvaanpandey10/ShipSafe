import { describe, expect, it } from "vitest";
import type {
  CreateReleaseRecordInput,
  ReleaseRecord,
  ReleaseRepository,
  TransitionReleaseRecordInput,
} from "../data/release-repository.js";
import type { UserProfile } from "../data/user-repository.js";
import type { ReleaseStatus } from "../domain/release-lifecycle.js";
import { ReleaseServiceError, createReleaseService } from "./release-service.js";

const user: UserProfile = {
  id: "user-1",
  githubId: 123n,
  username: "octocat",
  avatarUrl: "https://example.test/avatar.png",
};

const otherUser: UserProfile = { ...user, id: "user-2", username: "other" };

const input = {
  githubRepoId: 456n,
  idempotencyKey: "request-unique-1",
  releaseBranch: "main",
  targetCommitSha: "a".repeat(40),
  version: "1.2.3",
  tag: "v1.2.3",
  changelog: "## Features\n\n- Add a thing",
  readinessSnapshot: { summary: { canPublish: true }, checks: [] },
};

function record(
  overrides: Partial<{
    id: string;
    ownerUserId: string;
    status: ReleaseStatus;
    tagCreatedAt: Date | null;
    publishedAt: Date | null;
    archivedAt: Date | null;
    input: typeof input;
  }> = {},
): ReleaseRecord {
  const data = overrides.input ?? input;
  return {
    id: overrides.id ?? "release-1",
    ownerUserId: overrides.ownerUserId ?? user.id,
    repositoryId: "repository-1",
    status: overrides.status ?? "REVIEW",
    idempotencyKey: data.idempotencyKey,
    releaseBranch: data.releaseBranch,
    targetCommitSha: data.targetCommitSha,
    version: data.version,
    tag: data.tag,
    changelog: data.changelog,
    readinessSnapshot: data.readinessSnapshot,
    confirmedAt: null,
    tagCreatedAt: overrides.tagCreatedAt ?? null,
    publishedAt: overrides.publishedAt ?? null,
    archivedAt: overrides.archivedAt ?? null,
    failureStage: null,
    failureCode: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    repository: { githubRepoId: data.githubRepoId },
  } as unknown as ReleaseRecord;
}

function setup(initial: ReleaseRecord[] = []) {
  const rows = new Map(initial.map((item) => [item.id, item]));
  const calls: TransitionReleaseRecordInput[] = [];
  let forceTransitionConflict = false;

  const repository: ReleaseRepository = {
    async findOwned(id, ownerUserId) {
      const item = rows.get(id);
      return item?.ownerUserId === ownerUserId ? item : null;
    },
    async listOwned(query) {
      return [...rows.values()]
        .filter((item) => item.ownerUserId === query.ownerUserId)
        .filter(
          (item) =>
            query.githubRepoId === undefined || item.repository.githubRepoId === query.githubRepoId,
        )
        .filter(
          (item) =>
            query.before === undefined ||
            item.createdAt < query.before.createdAt ||
            (item.createdAt.getTime() === query.before.createdAt.getTime() &&
              item.id < query.before.id),
        )
        .sort(
          (left, right) =>
            right.createdAt.getTime() - left.createdAt.getTime() || right.id.localeCompare(left.id),
        )
        .slice(0, query.take);
    },
    async findByIdempotencyKey(ownerUserId, key) {
      return (
        [...rows.values()].find(
          (item) => item.ownerUserId === ownerUserId && item.idempotencyKey === key,
        ) ?? null
      );
    },
    async findMatchingReview(query) {
      return (
        [...rows.values()].find(
          (item) =>
            item.ownerUserId === query.ownerUserId &&
            item.status === "REVIEW" &&
            item.repository.githubRepoId === query.githubRepoId &&
            item.releaseBranch === query.releaseBranch &&
            item.targetCommitSha === query.targetCommitSha &&
            item.version === query.version &&
            item.tag === query.tag &&
            item.changelog === query.changelog,
        ) ?? null
      );
    },
    async create(value: CreateReleaseRecordInput) {
      const item = record({
        id: `release-${rows.size + 1}`,
        input: { ...value, readinessSnapshot: JSON.parse(JSON.stringify(value.readinessSnapshot)) },
      });
      rows.set(item.id, item);
      return item;
    },
    async deleteReviewOwned(id, ownerUserId) {
      const item = rows.get(id);
      if (!item || item.ownerUserId !== ownerUserId || item.status !== "REVIEW") return false;
      return rows.delete(id);
    },
    async deleteAllOwnedReviews(ownerUserId) {
      let deleted = 0;
      for (const [id, item] of rows) {
        if (item.ownerUserId === ownerUserId && item.status === "REVIEW") {
          rows.delete(id);
          deleted += 1;
        }
      }
      return deleted;
    },
    async archivePublishedOwned(id, ownerUserId) {
      const item = rows.get(id);
      if (
        !item ||
        item.ownerUserId !== ownerUserId ||
        item.status !== "PUBLISHED" ||
        item.archivedAt !== null
      ) {
        return false;
      }
      rows.set(id, { ...item, archivedAt: new Date() });
      return true;
    },
    async restorePublishedOwned(id, ownerUserId) {
      const item = rows.get(id);
      if (
        !item ||
        item.ownerUserId !== ownerUserId ||
        item.status !== "PUBLISHED" ||
        item.archivedAt === null
      ) {
        return false;
      }
      rows.set(id, { ...item, archivedAt: null });
      return true;
    },
    async deleteHistoryOwned(id, ownerUserId) {
      const item = rows.get(id);
      if (
        !item ||
        item.ownerUserId !== ownerUserId ||
        (item.status !== "REVIEW" && item.status !== "PUBLISHED")
      ) {
        return false;
      }
      return rows.delete(id);
    },
    async deleteAllOwnedEligibleHistory(ownerUserId) {
      let deleted = 0;
      for (const [id, item] of rows) {
        if (
          item.ownerUserId === ownerUserId &&
          (item.status === "REVIEW" || item.status === "PUBLISHED")
        ) {
          rows.delete(id);
          deleted += 1;
        }
      }
      return deleted;
    },
    async transition(value) {
      calls.push(value);
      if (forceTransitionConflict) return null;
      const item = rows.get(value.id);
      if (
        item === undefined ||
        item.ownerUserId !== value.ownerUserId ||
        item.status !== value.currentStatus
      )
        return null;

      const updated = {
        ...item,
        status: value.nextStatus,
        tagCreatedAt: value.nextStatus === "TAG_CREATED" ? new Date() : item.tagCreatedAt,
        publishedAt: value.nextStatus === "PUBLISHED" ? new Date() : item.publishedAt,
        failureStage: value.nextStatus === "FAILED" ? (value.failureStage ?? null) : null,
        failureCode: value.nextStatus === "FAILED" ? (value.failureCode ?? null) : null,
      } as ReleaseRecord;
      rows.set(item.id, updated);
      return updated;
    },
  };

  return {
    service: createReleaseService({ releases: repository }),
    rows,
    calls,
    setTransitionConflict(value: boolean) {
      forceTransitionConflict = value;
    },
  };
}

describe("release service", () => {
  it("creates a review draft with the immutable review snapshot", async () => {
    const { service } = setup();

    const created = await service.createDraft(user, input);

    expect(created.status).toBe("REVIEW");
    expect(created.tag).toBe("v1.2.3");
    expect(created.readinessSnapshot).toEqual(input.readinessSnapshot);
    expect(created.ownerUserId).toBe(user.id);
  });

  it("reuses the same release intent when readiness evidence changes on retry", async () => {
    const { service } = setup();

    const first = await service.createDraft(user, input);
    const second = await service.createDraft(user, {
      ...input,
      readinessSnapshot: {
        checks: [{ id: "ci-status", status: "warn" }],
        summary: { canPublish: true },
      },
    });

    expect(second.id).toBe(first.id);
  });

  it("reuses an identical review draft across separate idempotency keys", async () => {
    const { service, rows } = setup();

    const first = await service.createDraft(user, input);
    const second = await service.createDraft(user, {
      ...input,
      idempotencyKey: "request-unique-2",
    });

    expect(second.id).toBe(first.id);
    expect(rows.size).toBe(1);
  });

  it("does not reuse a draft when the changelog differs", async () => {
    const { service, rows } = setup();

    const first = await service.createDraft(user, input);
    const second = await service.createDraft(user, {
      ...input,
      idempotencyKey: "request-unique-2",
      changelog: "## Different notes",
    });

    expect(second.id).not.toBe(first.id);
    expect(rows.size).toBe(2);
  });

  it("returns the existing draft for a repeated idempotency key and identical intent", async () => {
    const { service } = setup();

    const first = await service.createDraft(user, input);
    const second = await service.createDraft(user, input);

    expect(second.id).toBe(first.id);
  });

  it("rejects reuse of an idempotency key for different intent", async () => {
    const { service } = setup();
    await service.createDraft(user, input);

    await expect(
      service.createDraft(user, { ...input, version: "1.2.4", tag: "v1.2.4" }),
    ).rejects.toMatchObject<Partial<ReleaseServiceError>>({
      code: "idempotency_conflict",
    });
  });

  it("does not expose another user's release", async () => {
    const { service } = setup([record()]);

    await expect(service.get(otherUser, "release-1")).rejects.toMatchObject({
      code: "release_not_found",
    });
  });

  it("lists only the signed-in owner's releases with bounded pagination", async () => {
    const first = record({ id: "release-a" });
    const second = record({
      id: "release-b",
      input: { ...input, idempotencyKey: "request-2" },
    });
    const { service } = setup([
      first,
      second,
      record({ id: "other-user", ownerUserId: otherUser.id }),
    ]);

    const page = await service.list(user, { limit: 1 });

    expect(page.releases).toHaveLength(1);
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toBe(page.releases[0]?.id);
    const next = await service.list(user, { limit: 1, cursor: page.nextCursor ?? undefined });
    expect(next.releases).toHaveLength(1);
    expect(next.releases[0]?.ownerUserId).toBe(user.id);
    expect(next.hasMore).toBe(false);
  });

  it("rejects a cursor that is not owned by the signed-in user", async () => {
    const { service } = setup([record({ id: "private-release", ownerUserId: otherUser.id })]);
    await expect(
      service.list(user, { limit: 10, cursor: "private-release" }),
    ).rejects.toMatchObject({ code: "invalid_cursor" });
  });

  it("deletes only an owned REVIEW draft", async () => {
    const { service, rows } = setup([record()]);
    await service.deleteDraft(user, "release-1");
    expect(rows.has("release-1")).toBe(false);
  });

  it("does not delete another user's draft or a non-review release", async () => {
    const { service, rows } = setup([
      record({ id: "private", ownerUserId: otherUser.id }),
      record({ id: "published", status: "PUBLISHED" }),
    ]);
    await expect(service.deleteDraft(user, "private")).rejects.toMatchObject({
      code: "release_not_found",
    });
    await expect(service.deleteDraft(user, "published")).rejects.toMatchObject({
      code: "draft_not_deletable",
    });
    expect(rows.has("private")).toBe(true);
    expect(rows.has("published")).toBe(true);
  });

  it("deletes all and only the signed-in user's REVIEW drafts", async () => {
    const { service, rows } = setup([
      record({ id: "draft-one" }),
      record({ id: "draft-two", input: { ...input, idempotencyKey: "request-two" } }),
      record({ id: "published", status: "PUBLISHED" }),
      record({ id: "other-draft", ownerUserId: otherUser.id }),
    ]);
    expect(await service.deleteAllDrafts(user)).toBe(2);
    expect([...rows.keys()].sort()).toEqual(["other-draft", "published"]);
  });

  it("archives and restores only the signed-in owner's published history", async () => {
    const { service, rows } = setup([
      record({ status: "PUBLISHED" }),
      record({ id: "private", ownerUserId: otherUser.id, status: "PUBLISHED" }),
    ]);

    await service.archivePublished(user, "release-1");
    expect(rows.get("release-1")?.archivedAt).toBeInstanceOf(Date);
    await expect(service.archivePublished(user, "release-1")).rejects.toMatchObject({
      code: "history_archive_conflict",
    });
    await service.restorePublished(user, "release-1");
    expect(rows.get("release-1")?.archivedAt).toBeNull();
    await expect(service.archivePublished(user, "private")).rejects.toMatchObject({
      code: "release_not_found",
    });
  });

  it("deletes published ShipSafe history but protects in-progress and failed attempts", async () => {
    const { service, rows } = setup([
      record({ status: "PUBLISHED" }),
      record({ id: "publishing", status: "PUBLISHING" }),
      record({ id: "failed", status: "FAILED" }),
    ]);

    await service.deleteHistoryRecord(user, "release-1");
    await expect(service.deleteHistoryRecord(user, "publishing")).rejects.toMatchObject({
      code: "history_record_not_deletable",
    });
    await expect(service.deleteHistoryRecord(user, "failed")).rejects.toMatchObject({
      code: "history_record_not_deletable",
    });
    expect(rows.has("release-1")).toBe(false);
    expect(rows.has("publishing")).toBe(true);
    expect(rows.has("failed")).toBe(true);
  });

  it("clears only owned REVIEW and PUBLISHED history records", async () => {
    const { service, rows } = setup([
      record({ id: "draft" }),
      record({ id: "published", status: "PUBLISHED" }),
      record({ id: "publishing", status: "PUBLISHING" }),
      record({ id: "tag-created", status: "TAG_CREATED" }),
      record({ id: "failed", status: "FAILED" }),
      record({ id: "blocked", status: "BLOCKED" }),
      record({ id: "cancelled", status: "CANCELLED" }),
      record({ id: "other", ownerUserId: otherUser.id, status: "PUBLISHED" }),
    ]);

    expect(await service.clearEligibleHistory(user)).toBe(2);
    expect([...rows.keys()].sort()).toEqual([
      "blocked",
      "cancelled",
      "failed",
      "other",
      "publishing",
      "tag-created",
    ]);
  });
  it("allows review to publishing and passes an owner-scoped compare-and-set", async () => {
    const { service, calls } = setup([record()]);

    const updated = await service.transition(user, "release-1", "PUBLISHING");

    expect(updated.status).toBe("PUBLISHING");
    expect(calls).toEqual([
      {
        id: "release-1",
        ownerUserId: user.id,
        currentStatus: "REVIEW",
        nextStatus: "PUBLISHING",
        failureStage: null,
        failureCode: null,
      },
    ]);
  });

  it("allows retry after failure to resume at publishing before a tag exists", async () => {
    const { service } = setup([record({ status: "FAILED", tagCreatedAt: null })]);

    const updated = await service.transition(user, "release-1", "PUBLISHING");

    expect(updated.status).toBe("PUBLISHING");
  });

  it("allows retry after failure to resume after tag creation when checkpoint exists", async () => {
    const { service } = setup([
      record({ status: "FAILED", tagCreatedAt: new Date("2026-01-02T00:00:00Z") }),
    ]);

    const updated = await service.transition(user, "release-1", "TAG_CREATED");

    expect(updated.status).toBe("TAG_CREATED");
  });

  it("rejects skipping the tag-created checkpoint", async () => {
    const { service } = setup([record({ status: "PUBLISHING" })]);

    await expect(service.transition(user, "release-1", "PUBLISHED")).rejects.toMatchObject({
      name: "InvalidReleaseTransitionError",
    });
  });

  it("rejects terminal-state transitions", async () => {
    const { service } = setup([record({ status: "PUBLISHED" })]);

    await expect(service.transition(user, "release-1", "FAILED")).rejects.toMatchObject({
      name: "InvalidReleaseTransitionError",
    });
  });

  it("reports a conflict when another request changes the status concurrently", async () => {
    const setupResult = setup([record()]);
    setupResult.setTransitionConflict(true);

    await expect(
      setupResult.service.transition(user, "release-1", "PUBLISHING"),
    ).rejects.toMatchObject({ code: "transition_conflict" });
  });
});
