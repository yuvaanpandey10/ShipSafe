import { z } from "zod";

/** The part of GitHub's user object that ShipSafe uses. */
export const githubUserSchema = z.object({
  id: z.number().int().positive(),
  login: z.string().min(1),
  // The avatar ends up in an <img src>, so only https URLs are accepted.
  avatar_url: z.url({ protocol: /^https$/ }),
});
