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
