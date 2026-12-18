import { z } from "zod";

/** GET /api/me. githubId is a string because JSON cannot carry a BigInt. */
export const meResponseSchema = z.object({
  id: z.string(),
  githubId: z.string().regex(/^\d+$/),
  username: z.string(),
  avatarUrl: z.string(),
});

export type MeResponse = z.infer<typeof meResponseSchema>;

/** One repository. githubRepoId is a digit string because JSON cannot carry a BigInt. */
export const repositoryItemSchema = z.object({
  githubRepoId: z.string().regex(/^\d+$/),
  fullName: z.string(),
  defaultBranch: z.string(),
  selected: z.boolean(),
});

export type RepositoryItem = z.infer<typeof repositoryItemSchema>;

/** GET /api/repositories?query= */
export const repositoryListQuerySchema = z.object({
  query: z.string().max(100).optional(),
});

/** GET /api/repositories response. */
export const repositoryListResponseSchema = z.object({
  repositories: z.array(repositoryItemSchema),
});

export type RepositoryListResponse = z.infer<typeof repositoryListResponseSchema>;

/** POST /api/repositories/select body. Only the id: name and branch come from GitHub. */
export const selectRepositoryBodySchema = z.object({
  githubRepoId: z.string().regex(/^\d{1,19}$/),
});

export type SelectRepositoryBody = z.infer<typeof selectRepositoryBodySchema>;

import { RELEASE_STATUSES } from "../domain/release-lifecycle.js";
import { parseStableVersion } from "../domain/version-proposal.js";

export const createReleaseBodySchema = z
  .object({
    githubRepoId: z.string().regex(/^\d{1,19}$/),
    idempotencyKey: z.string().min(1).max(200),
    releaseBranch: z.string().min(1).max(255),
    targetCommitSha: z.string().regex(/^[a-f0-9]{40}$/i),
    version: z
      .string()
      .min(1)
      .max(100)
      .refine((value) => parseStableVersion(value) !== null, {
        message: "Version must be a stable semantic version (MAJOR.MINOR.PATCH).",
      }),
    tag: z.string().min(1).max(120),
    changelog: z.string().max(100_000),
    readinessSnapshot: z.record(z.string(), z.unknown()),
  })
  .superRefine((value, context) => {
    if (value.tag !== `v${value.version}`) {
      context.addIssue({
        code: "custom",
        path: ["tag"],
        message: "Tag must exactly match v<version>.",
      });
    }
  });

/** Explicit publish confirmation. No client-controlled release intent is accepted here. */
export const publishReleaseBodySchema = z
  .object({
    confirmed: z.literal(true),
    acknowledgedWarningIds: z.array(z.string().min(1).max(120)).max(100).default([]),
  })
  .strict();

export const releaseResponseSchema = z.object({
  id: z.string(),
  githubRepoId: z.string().regex(/^\d+$/),
  status: z.enum(RELEASE_STATUSES),
  releaseBranch: z.string(),
  targetCommitSha: z.string(),
  version: z.string(),
  tag: z.string(),
  changelog: z.string(),
  readinessSnapshot: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
  updatedAt: z.string(),
  confirmedAt: z.string().nullable(),
  tagCreatedAt: z.string().nullable(),
  publishedAt: z.string().nullable(),
  failureStage: z.string().nullable(),
  failureCode: z.string().nullable(),
});

/** GET /api/releases query. Cursors are opaque owner-scoped release IDs. */
export const releaseHistoryQuerySchema = z.object({
  githubRepoId: z
    .string()
    .regex(/^\d{1,19}$/)
    .optional(),
  limit: z
    .string()
    .regex(/^(?:[1-9]|[1-4][0-9]|50)$/)
    .optional(),
  cursor: z.string().min(1).max(100).optional(),
  includeArchived: z.enum(["true", "false"]).optional(),
});

export const releaseHistoryItemSchema = z.object({
  id: z.string(),
  githubRepoId: z.string().regex(/^\d+$/),
  repositoryName: z.string(),
  status: z.enum(RELEASE_STATUSES),
  version: z.string(),
  tag: z.string(),
  targetCommitSha: z.string(),
  createdAt: z.string(),
  publishedAt: z.string().nullable(),
  archivedAt: z.string().nullable(),
  githubReleaseUrl: z.string().url().nullable(),
  failureStage: z.string().nullable(),
  failureCode: z.string().nullable(),
});

export const releaseHistoryResponseSchema = z.object({
  releases: z.array(releaseHistoryItemSchema),
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
});

export type ReleaseHistoryResponse = z.infer<typeof releaseHistoryResponseSchema>;
