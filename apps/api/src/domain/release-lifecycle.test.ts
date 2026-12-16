import { describe, expect, it } from "vitest";
import {
  assertReleaseTransition,
  InvalidReleaseTransitionError,
  type ReleaseStatus,
} from "./release-lifecycle.js";

describe("assertReleaseTransition", () => {
  const validTransitions: readonly [ReleaseStatus, ReleaseStatus][] = [
    ["REVIEW", "PUBLISHING"],
    ["REVIEW", "BLOCKED"],
    ["REVIEW", "CANCELLED"],
    ["PUBLISHING", "TAG_CREATED"],
    ["PUBLISHING", "FAILED"],
    ["PUBLISHING", "BLOCKED"],
    ["TAG_CREATED", "PUBLISHED"],
    ["TAG_CREATED", "FAILED"],
    ["BLOCKED", "REVIEW"],
    ["BLOCKED", "CANCELLED"],
  ];

  it.each(validTransitions)("allows %s -> %s", (current, requested) => {
    expect(() => assertReleaseTransition(current, requested, null)).not.toThrow();
  });

  it("allows retry from FAILED at PUBLISHING when no tag was created", () => {
    expect(() => assertReleaseTransition("FAILED", "PUBLISHING", null)).not.toThrow();
  });

  it("allows retry from FAILED at TAG_CREATED when the tag already exists", () => {
    expect(() =>
      assertReleaseTransition("FAILED", "TAG_CREATED", new Date("2026-12-01T00:00:00Z")),
    ).not.toThrow();
  });

  it("rejects retry at TAG_CREATED when no tag timestamp exists", () => {
    expect(() => assertReleaseTransition("FAILED", "TAG_CREATED", null)).toThrow(
      InvalidReleaseTransitionError,
    );
  });

  it("rejects retry at PUBLISHING when the tag already exists", () => {
    expect(() =>
      assertReleaseTransition("FAILED", "PUBLISHING", new Date("2026-12-01T00:00:00Z")),
    ).toThrow(InvalidReleaseTransitionError);
  });

  it("rejects transitions out of terminal states", () => {
    expect(() => assertReleaseTransition("PUBLISHED", "PUBLISHING", null)).toThrow(
      InvalidReleaseTransitionError,
    );
    expect(() => assertReleaseTransition("CANCELLED", "REVIEW", null)).toThrow(
      InvalidReleaseTransitionError,
    );
  });

  it("rejects skipping the tag-created checkpoint", () => {
    expect(() => assertReleaseTransition("PUBLISHING", "PUBLISHED", null)).toThrow(
      InvalidReleaseTransitionError,
    );
  });
});
