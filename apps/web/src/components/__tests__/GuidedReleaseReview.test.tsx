import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, type ReadinessResult } from "../../api/client";
import GuidedReleaseReview from "../GuidedReleaseReview";

vi.mock("../../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api/client")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getReadiness: vi.fn(),
      recheckReadiness: vi.fn(),
      createReleaseDraft: vi.fn(),
      publishRelease: vi.fn(),
    },
  };
});

const repository = {
  githubRepoId: "repo-123",
  fullName: "owner/project",
  defaultBranch: "main",
  selected: true,
};

const analysis = {
  repository: {
    githubRepoId: "repo-123",
    fullName: "owner/project",
    defaultBranch: "main",
  },
  latestReleaseTag: null,
  latestCommitSha: "a".repeat(40),
  commits: [],
  summary: {
    total: 0,
    conventional: 0,
    nonConventional: 0,
    compliancePercent: 100,
    breaking: 0,
  },
  truncated: false,
  totalAvailable: 0,
};

const readiness: ReadinessResult = {
  repository: {
    githubRepoId: "repo-123",
    fullName: "owner/project",
    defaultBranch: "main",
  },
  checks: [
    {
      id: "ci-warning",
      status: "warn",
      severity: "warning",
      message: "CI status requires review.",
      acknowledgmentRequired: true,
    },
  ],
  summary: {
    canPublish: true,
    blockingFailures: [],
    acknowledgmentRequiredWarnings: ["ci-warning"],
    requiresAcknowledgment: true,
  },
};

function renderReview() {
  return render(
    <GuidedReleaseReview
      repository={repository}
      analysis={analysis}
      version="1.0.0"
      tag="v1.0.0"
      changelog="# Release notes"
      onPublished={vi.fn()}
      onDraftSaved={vi.fn()}
      onPublishingChange={vi.fn()}
    />,
  );
}

describe("GuidedReleaseReview", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(api.getReadiness).mockReset();
    vi.mocked(api.recheckReadiness).mockReset();
    vi.mocked(api.createReleaseDraft).mockReset();
    vi.mocked(api.publishRelease).mockReset();
    vi.mocked(api.getReadiness).mockResolvedValue(readiness);
  });

  it("exposes a named region and keeps publishing disabled until acknowledgments and confirmation", async () => {
    renderReview();

    expect(screen.getByRole("region", { name: "Review and publish" })).toBeInTheDocument();

    const publishButton = await screen.findByRole("button", {
      name: "Confirm and publish release",
    });

    expect(publishButton).toBeDisabled();

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /I understand and accept: CI status requires review/i,
      }),
    );

    expect(publishButton).toBeDisabled();

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /I reviewed this repository, version, commit, changelog/i,
      }),
    );

    await waitFor(() => expect(publishButton).toBeEnabled());

    expect(api.createReleaseDraft).not.toHaveBeenCalled();
    expect(api.publishRelease).not.toHaveBeenCalled();
  });

  it("saves a release draft without publishing and exposes it in the review", async () => {
    const savedDraft = {
      id: "release-draft-1",
      githubRepoId: "repo-123",
      status: "REVIEW" as const,
      releaseBranch: "main",
      targetCommitSha: "a".repeat(40),
      version: "1.0.0",
      tag: "v1.0.0",
      changelog: "# Release notes",
      readinessSnapshot: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      confirmedAt: null,
      tagCreatedAt: null,
      publishedAt: null,
      failureStage: null,
      failureCode: null,
    };
    vi.mocked(api.createReleaseDraft).mockResolvedValue(savedDraft);
    const onDraftSaved = vi.fn();

    render(
      <GuidedReleaseReview
        repository={repository}
        analysis={analysis}
        version="1.0.0"
        tag="v1.0.0"
        changelog="# Release notes"
        onPublished={vi.fn()}
        onDraftSaved={onDraftSaved}
        onPublishingChange={vi.fn()}
      />,
    );

    await screen.findByText("No blocking failures");
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));

    await waitFor(() => expect(api.createReleaseDraft).toHaveBeenCalledOnce());
    expect(api.publishRelease).not.toHaveBeenCalled();
    expect(onDraftSaved).toHaveBeenCalledOnce();
    expect(await screen.findByText(/Draft saved successfully/)).toBeInTheDocument();
  });

  it("restores the last readiness snapshot after refresh but requires a live re-check", async () => {
    const storageKey = `shipsafe.readiness:repo-123:main:${"a".repeat(40)}:v1.0.0`;
    window.localStorage.setItem(storageKey, JSON.stringify(readiness));
    vi.mocked(api.getReadiness).mockRejectedValue(
      new Error("GitHub readiness temporarily unavailable"),
    );

    renderReview();

    expect(await screen.findByText("CI status requires review.")).toBeInTheDocument();
    expect(
      screen.getByText(/Showing the saved readiness snapshot for this exact commit and tag/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm and publish release" })).toBeDisabled();
    expect(api.getReadiness).toHaveBeenCalledOnce();
  });

  it("keeps publishing disabled when readiness has blocking failures", async () => {
    vi.mocked(api.getReadiness).mockResolvedValue({
      ...readiness,
      checks: [
        {
          id: "branch-check",
          status: "fail",
          severity: "blocking",
          message: "Branch is not up to date.",
          acknowledgmentRequired: false,
        },
      ],
      summary: {
        canPublish: false,
        blockingFailures: ["branch-check"],
        acknowledgmentRequiredWarnings: [],
        requiresAcknowledgment: false,
      },
    });

    renderReview();

    expect(await screen.findByText("Publishing blocked")).toBeInTheDocument();

    expect(screen.getByRole("button", { name: "Confirm and publish release" })).toBeDisabled();
  });
});
