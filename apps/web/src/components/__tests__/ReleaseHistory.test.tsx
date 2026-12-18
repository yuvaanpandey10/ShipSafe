import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api/client";
import ReleaseHistory from "../ReleaseHistory";

vi.mock("../../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api/client")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getReleaseHistory: vi.fn(),
      getRelease: vi.fn(),
      getCommitAnalysis: vi.fn(),
      deleteReleaseDraft: vi.fn(),
      deleteAllReleaseDrafts: vi.fn(),
      archivePublishedRelease: vi.fn(),
      restorePublishedRelease: vi.fn(),
      deleteReleaseHistoryRecord: vi.fn(),
      clearEligibleReleaseHistory: vi.fn(),
    },
  };
});

describe("ReleaseHistory", () => {
  beforeEach(() => {
    vi.mocked(api.getReleaseHistory).mockReset();
    vi.mocked(api.getRelease).mockReset();
    vi.mocked(api.getCommitAnalysis).mockReset();
    vi.mocked(api.deleteReleaseDraft).mockReset();
    vi.mocked(api.deleteAllReleaseDrafts).mockReset();
    vi.mocked(api.archivePublishedRelease).mockReset();
    vi.mocked(api.restorePublishedRelease).mockReset();
    vi.mocked(api.deleteReleaseHistoryRecord).mockReset();
    vi.mocked(api.clearEligibleReleaseHistory).mockReset();
    vi.restoreAllMocks();
  });

  it("announces loading and then displays the empty state", async () => {
    vi.mocked(api.getReleaseHistory).mockResolvedValue({
      releases: [],
      hasMore: false,
      nextCursor: null,
    });

    render(<ReleaseHistory />);

    expect(screen.getByRole("status")).toHaveTextContent("Loading release history");

    expect(await screen.findByText("No releases yet")).toBeInTheDocument();
  });

  const draftItem = {
    id: "draft-1",
    githubRepoId: "123",
    repositoryName: "octocat/example",
    status: "REVIEW" as const,
    version: "1.2.3",
    tag: "v1.2.3",
    targetCommitSha: "a".repeat(40),
    createdAt: "2026-12-16T00:00:00.000Z",
    publishedAt: null,
    archivedAt: null,
    githubReleaseUrl: null,
    failureStage: null,
    failureCode: null,
  };

  const draftDetail = {
    id: "draft-1",
    githubRepoId: "123",
    status: "REVIEW" as const,
    releaseBranch: "main",
    targetCommitSha: "a".repeat(40),
    version: "1.2.3",
    tag: "v1.2.3",
    changelog: "## Changes",
    readinessSnapshot: {},
    createdAt: "2026-12-16T00:00:00.000Z",
    updatedAt: "2026-12-16T00:00:00.000Z",
    confirmedAt: null,
    tagCreatedAt: null,
    publishedAt: null,
    failureStage: null,
    failureCode: null,
  };

  it("opens a dedicated management panel with safe published history actions", async () => {
    vi.mocked(api.getReleaseHistory).mockResolvedValue({
      releases: [
        draftItem,
        {
          ...draftItem,
          id: "published-1",
          status: "PUBLISHED",
          version: "1.0.0",
          tag: "v1.0.0",
          publishedAt: "2026-12-18T00:00:00.000Z",
          githubReleaseUrl: "https://github.com/octocat/example/releases/tag/v1.0.0",
        },
      ],
      hasMore: false,
      nextCursor: null,
    });

    render(<ReleaseHistory />);

    expect(await screen.findByText("1.2.3")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Delete draft 1.2.3 v1.2.3" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Manage history" }));

    expect(screen.getByRole("region", { name: "Release history" })).toBeInTheDocument();
    expect(screen.getByText(/never delete GitHub Releases or tags/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete draft 1.2.3 v1.2.3" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete draft 1.0.0/ })).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Archive published history 1.0.0 v1.0.0" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Delete published history 1.0.0 v1.0.0" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear eligible history" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete all drafts" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Done managing" }));
    expect(
      screen.queryByRole("button", { name: "Delete draft 1.2.3 v1.2.3" }),
    ).not.toBeInTheDocument();
  });

  it("deletes one draft only after confirmation", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.mocked(api.getReleaseHistory)
      .mockResolvedValueOnce({
        releases: [draftItem],
        hasMore: false,
        nextCursor: null,
      })
      .mockResolvedValue({ releases: [], hasMore: false, nextCursor: null });
    vi.mocked(api.deleteReleaseDraft).mockResolvedValue(undefined);

    render(<ReleaseHistory />);

    fireEvent.click(await screen.findByRole("button", { name: "Manage history" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete draft 1.2.3 v1.2.3" }));

    expect(api.deleteReleaseDraft).toHaveBeenCalledWith("draft-1");
    expect(await screen.findByText("No releases yet")).toBeInTheDocument();
  });

  it("offers a separately confirmed delete-all-drafts action", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.mocked(api.getReleaseHistory)
      .mockResolvedValueOnce({
        releases: [draftItem],
        hasMore: false,
        nextCursor: null,
      })
      .mockResolvedValue({ releases: [], hasMore: false, nextCursor: null });
    vi.mocked(api.deleteAllReleaseDrafts).mockResolvedValue({ deletedCount: 1 });

    render(<ReleaseHistory />);

    fireEvent.click(await screen.findByRole("button", { name: "Manage history" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete all drafts" }));

    expect(api.deleteAllReleaseDrafts).toHaveBeenCalledOnce();
    expect(await screen.findByText("No releases yet")).toBeInTheDocument();
  });

  it("archives a published record and offers restore without changing GitHub", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const published = {
      ...draftItem,
      id: "published-1",
      status: "PUBLISHED" as const,
      version: "1.0.0",
      tag: "v1.0.0",
      publishedAt: "2026-12-18T00:00:00.000Z",
      githubReleaseUrl: "https://github.com/octocat/example/releases/tag/v1.0.0",
    };
    vi.mocked(api.getReleaseHistory)
      .mockResolvedValueOnce({ releases: [published], hasMore: false, nextCursor: null })
      .mockResolvedValueOnce({ releases: [], hasMore: false, nextCursor: null })
      .mockResolvedValue({
        releases: [{ ...published, archivedAt: "2026-12-18T01:00:00.000Z" }],
        hasMore: false,
        nextCursor: null,
      });
    vi.mocked(api.archivePublishedRelease).mockResolvedValue(undefined);
    vi.mocked(api.restorePublishedRelease).mockResolvedValue(undefined);

    render(<ReleaseHistory />);
    fireEvent.click(await screen.findByRole("button", { name: "Manage history" }));
    fireEvent.click(screen.getByRole("button", { name: "Archive published history 1.0.0 v1.0.0" }));
    expect(api.archivePublishedRelease).toHaveBeenCalledWith("published-1");
    fireEvent.click(await screen.findByRole("button", { name: "Show archived" }));
    expect(
      await screen.findByRole("button", { name: "Restore published history 1.0.0 v1.0.0" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Restore published history 1.0.0 v1.0.0" }));
    expect(api.restorePublishedRelease).toHaveBeenCalledWith("published-1");
  });

  it("permanently deletes published history only after a clear warning", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const published = {
      ...draftItem,
      id: "published-1",
      status: "PUBLISHED" as const,
      version: "1.0.0",
      tag: "v1.0.0",
      publishedAt: "2026-12-18T00:00:00.000Z",
      githubReleaseUrl: "https://github.com/octocat/example/releases/tag/v1.0.0",
    };
    vi.mocked(api.getReleaseHistory)
      .mockResolvedValueOnce({ releases: [published], hasMore: false, nextCursor: null })
      .mockResolvedValue({ releases: [], hasMore: false, nextCursor: null });
    vi.mocked(api.deleteReleaseHistoryRecord).mockResolvedValue(undefined);

    render(<ReleaseHistory />);
    fireEvent.click(await screen.findByRole("button", { name: "Manage history" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete published history 1.0.0 v1.0.0" }));
    expect(api.deleteReleaseHistoryRecord).toHaveBeenCalledWith("published-1");
    expect(await screen.findByText("No releases yet")).toBeInTheDocument();
  });

  it("clears all eligible history through one separately confirmed action", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.mocked(api.getReleaseHistory)
      .mockResolvedValueOnce({
        releases: [draftItem],
        hasMore: false,
        nextCursor: null,
      })
      .mockResolvedValue({ releases: [], hasMore: false, nextCursor: null });
    vi.mocked(api.clearEligibleReleaseHistory).mockResolvedValue({ deletedCount: 1 });

    render(<ReleaseHistory />);
    fireEvent.click(await screen.findByRole("button", { name: "Manage history" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear eligible history" }));
    expect(api.clearEligibleReleaseHistory).toHaveBeenCalledOnce();
    expect(await screen.findByText("No releases yet")).toBeInTheDocument();
  });
  it("hands a resumed saved review to the dashboard and closes its history detail", async () => {
    const onResumeReview = vi.fn();
    const analysis = {
      repository: { githubRepoId: "123", fullName: "octocat/example", defaultBranch: "main" },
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
    vi.mocked(api.getReleaseHistory).mockResolvedValue({
      releases: [draftItem],
      hasMore: false,
      nextCursor: null,
    });
    vi.mocked(api.getRelease).mockResolvedValue(draftDetail);
    vi.mocked(api.getCommitAnalysis).mockResolvedValue(analysis);

    render(<ReleaseHistory onResumeReview={onResumeReview} />);

    const releaseButton = await screen.findByRole("button", { name: /octocat\/example/ });
    expect(releaseButton).not.toBeNull();
    fireEvent.click(releaseButton!);
    fireEvent.click(await screen.findByRole("button", { name: "Resume review" }));

    await waitFor(() => {
      expect(onResumeReview).toHaveBeenCalledWith({ release: draftDetail, analysis });
    });
    expect(
      await screen.findByText("Select a release to inspect its saved details."),
    ).toBeInTheDocument();
  });

  it("announces a load failure accessibly", async () => {
    vi.mocked(api.getReleaseHistory).mockRejectedValue(new Error("Service unavailable"));

    render(<ReleaseHistory />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Release history could not be loaded",
    );

    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  });
});
