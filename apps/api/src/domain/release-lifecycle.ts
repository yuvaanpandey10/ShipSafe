export const RELEASE_STATUSES = [
  "REVIEW",
  "PUBLISHING",
  "TAG_CREATED",
  "PUBLISHED",
  "BLOCKED",
  "FAILED",
  "CANCELLED",
] as const;

export type ReleaseStatus = (typeof RELEASE_STATUSES)[number];

export class InvalidReleaseTransitionError extends Error {
  readonly current: ReleaseStatus;
  readonly requested: ReleaseStatus;

  constructor(current: ReleaseStatus, requested: ReleaseStatus) {
    super(`Invalid release transition: ${current} -> ${requested}`);
    this.name = "InvalidReleaseTransitionError";
    this.current = current;
    this.requested = requested;
  }
}

const TRANSITIONS: Readonly<Record<ReleaseStatus, readonly ReleaseStatus[]>> = {
  REVIEW: ["PUBLISHING", "BLOCKED", "CANCELLED"],
  PUBLISHING: ["TAG_CREATED", "FAILED", "BLOCKED"],
  TAG_CREATED: ["PUBLISHED", "FAILED"],
  PUBLISHED: [],
  BLOCKED: ["REVIEW", "CANCELLED"],
  FAILED: ["PUBLISHING", "TAG_CREATED"],
  CANCELLED: [],
};

/**
 * Validates a lifecycle change without performing persistence or external side effects.
 * A failed attempt can resume at TAG_CREATED only when the tag timestamp proves
 * that the tag already exists; otherwise it must resume at PUBLISHING.
 */
export function assertReleaseTransition(
  current: ReleaseStatus,
  requested: ReleaseStatus,
  tagCreatedAt: Date | null,
): void {
  if (current === "FAILED") {
    const expectedRetryStatus: ReleaseStatus = tagCreatedAt === null ? "PUBLISHING" : "TAG_CREATED";
    if (requested === expectedRetryStatus) return;
    throw new InvalidReleaseTransitionError(current, requested);
  }

  if (!TRANSITIONS[current].includes(requested)) {
    throw new InvalidReleaseTransitionError(current, requested);
  }
}
