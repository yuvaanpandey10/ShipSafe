import { z } from "zod";

/** GET /api/me. githubId is a string because JSON cannot carry a BigInt. */
export const meResponseSchema = z.object({
  id: z.string(),
  githubId: z.string().regex(/^\d+$/),
  username: z.string(),
  avatarUrl: z.string(),
});

export type MeResponse = z.infer<typeof meResponseSchema>;
