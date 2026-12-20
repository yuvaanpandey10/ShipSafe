import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api/client";
import ReleaseHistory from "../ReleaseHistory";

function renderWithQueryClient(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const result = render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);

  return {
    ...result,
    rerender: (nextUi: ReactNode) =>
      result.rerender(<QueryClientProvider client={queryClient}>{nextUi}</QueryClientProvider>),
  };
}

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

    renderWithQueryClient(<ReleaseHistory />);

    expect(screen.getByRole("status")).toHaveTextContent("Loading release history");

    expect(await screen.findByText("No published releases")).toBeInTheDocument();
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

    renderWithQueryClient(<ReleaseHistory view="manage-history" />);

    expect(await screen.findByText("1.2.3")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Manage history" })).toBeInTheDocument();
    expect(screen.getByText(/never delete GitHub Releases or tags/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete draft 1.2.3 v1.2.3" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete draft 1.0.0/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Archive v1.0.0" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Delete published history 1.0.0 v1.0.0" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear eligible history" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete all drafts" })).toBeInTheDocument();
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

    renderWithQueryClient(<ReleaseHistory view="manage-history" />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete draft 1.2.3 v1.2.3" }));

    expect(api.deleteReleaseDraft).toHaveBeenCalledWith("draft-1");
    expect(await screen.findByText("No active releases")).toBeInTheDocument();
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

    renderWithQueryClient(<ReleaseHistory view="manage-history" />);

    fireEvent.click(await screen.findByRole("button", { name: "Delete all drafts" }));

    expect(api.deleteAllReleaseDrafts).toHaveBeenCalledOnce();
    expect(await screen.findByText("No active releases")).toBeInTheDocument();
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

    const { rerender } = renderWithQueryClient(<ReleaseHistory view="manage-history" />);
    fireEvent.click(await screen.findByRole("button", { name: "Archive v1.0.0" }));
    expect(api.archivePublishedRelease).toHaveBeenCalledWith("published-1");
    rerenderWithQueryClient(<ReleaseHistory view="archived" />);
    expect(await screen.findByRole("button", { name: "Restore v1.0.0" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Restore v1.0.0" }));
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

    renderWithQueryClient(<ReleaseHistory view="manage-history" />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete published history 1.0.0 v1.0.0" }),
    );
    expect(api.deleteReleaseHistoryRecord).toHaveBeenCalledWith("published-1");
    expect(await screen.findByText("No active releases")).toBeInTheDocument();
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

    renderWithQueryClient(<ReleaseHistory view="manage-history" />);
    fireEvent.click(screen.getByRole("button", { name: "Clear eligible history" }));
    expect(api.clearEligibleReleaseHistory).toHaveBeenCalledOnce();
    expect(await screen.findByText("No active releases")).toBeInTheDocument();
  });
  it("opens saved release details as a dedicated page link", async () => {
    vi.mocked(api.getReleaseHistory).mockResolvedValue({
      releases: [draftItem],
      hasMore: false,
      nextCursor: null,
    });

    renderWithQueryClient(<ReleaseHistory view="drafts" />);

    const releaseLink = await screen.findByRole("link", { name: /octocat\/example/ });
    expect(releaseLink).toHaveAttribute("href", `/releases/${draftItem.id}`);
  });

  it("announces a load failure accessibly", async () => {
    vi.mocked(api.getReleaseHistory).mockRejectedValue(new Error("Service unavailable"));

    renderWithQueryClient(<ReleaseHistory />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Release history could not be loaded",
    );

    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  });
});
