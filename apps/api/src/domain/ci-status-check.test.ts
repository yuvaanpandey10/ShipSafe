import { describe, expect, it } from "vitest";
import { evaluateCiStatus, type CiStatusSnapshot } from "./ci-status-check.js";

describe("evaluateCiStatus", () => {
  it("passes when every reported check run and commit status succeeds", () => {
    const snapshot: CiStatusSnapshot = {
      checkRuns: [
        { status: "completed", conclusion: "success" },
        { status: "completed", conclusion: "success" },
      ],
      commitStatuses: [{ state: "success" }],
    };

    expect(evaluateCiStatus(snapshot)).toEqual({
      id: "ci-status",
      status: "pass",
      severity: "blocking",
      message: "All reported CI checks succeeded for this commit.",
      acknowledgmentRequired: false,
    });
  });

  it.each(["failure", "error"] as const)("blocks a commit status of %s", (state) => {
    expect(evaluateCiStatus({ checkRuns: [], commitStatuses: [{ state }] })).toMatchObject({
      status: "fail",
      severity: "blocking",
      acknowledgmentRequired: false,
    });
  });

  it.each(["failure", "timed_out", "cancelled", "action_required", "neutral", null])(
    "blocks a completed check run with conclusion %s",
    (conclusion) => {
      expect(
        evaluateCiStatus({
          checkRuns: [{ status: "completed", conclusion }],
          commitStatuses: [],
        }),
      ).toMatchObject({ status: "fail", severity: "blocking", acknowledgmentRequired: false });
    },
  );


  it("ignores a skipped workflow-specific check when required CI succeeds", () => {
    expect(
      evaluateCiStatus({
        checkRuns: [
          { status: "completed", conclusion: "success" },
          { status: "completed", conclusion: "skipped" },
        ],
        commitStatuses: [],
      }),
    ).toMatchObject({ status: "pass", severity: "blocking", acknowledgmentRequired: false });
  });
\n  it.each(["queued", "in_progress", "waiting", "requested", "pending"] as const)(
    "blocks while a check run is %s",
    (status) => {
      expect(
        evaluateCiStatus({
          checkRuns: [{ status, conclusion: null }],
          commitStatuses: [],
        }),
      ).toMatchObject({ status: "fail", severity: "blocking", acknowledgmentRequired: false });
    },
  );

  it("blocks while a commit status is pending", () => {
    expect(
      evaluateCiStatus({ checkRuns: [], commitStatuses: [{ state: "pending" }] }),
    ).toMatchObject({ status: "fail", severity: "blocking", acknowledgmentRequired: false });
  });

  it("warns and requires acknowledgment when no CI results exist", () => {
    expect(evaluateCiStatus({ checkRuns: [], commitStatuses: [] })).toEqual({
      id: "ci-status",
      status: "warn",
      severity: "warning",
      message:
        "No CI results were found for this commit. Continue only if you have verified the change yourself.",
      acknowledgmentRequired: true,
    });
  });

  it("does not let a successful result hide a running or failing result", () => {
    expect(
      evaluateCiStatus({
        checkRuns: [
          { status: "completed", conclusion: "success" },
          { status: "in_progress", conclusion: null },
        ],
        commitStatuses: [{ state: "success" }],
      }),
    ).toMatchObject({ status: "fail", severity: "blocking" });

    expect(
      evaluateCiStatus({
        checkRuns: [{ status: "completed", conclusion: "success" }],
        commitStatuses: [{ state: "failure" }],
      }),
    ).toMatchObject({ status: "fail", severity: "blocking" });
  });
});
