import { z } from "zod";

export const readinessInputSchema = z.object({
  githubRepoId: z.string().regex(/^\d{1,19}$/),
  releaseBranch: z.string().min(1).max(255),
  releaseCommitSha: z.string().regex(/^[0-9a-f]{40}$/i),
  proposedTag: z.string().min(1).max(255),
});

export const readinessQuerySchema = readinessInputSchema;

export const readinessResponseSchema = z.object({
  repository: z.object({
    githubRepoId: z.string().regex(/^\d+$/),
    fullName: z.string(),
    defaultBranch: z.string(),
  }),
  checks: z.array(
    z.object({
      id: z.string(),
      status: z.enum(["pass", "fail", "warn"]),
      severity: z.enum(["blocking", "warning"]),
      message: z.string(),
      acknowledgmentRequired: z.boolean(),
    }),
  ),
  summary: z.object({
    canPublish: z.boolean(),
    blockingFailures: z.array(z.string()),
    acknowledgmentRequiredWarnings: z.array(z.string()),
    requiresAcknowledgment: z.boolean(),
  }),
});

export type ReadinessInputBody = z.infer<typeof readinessInputSchema>;
export type ReadinessResponse = z.infer<typeof readinessResponseSchema>;
