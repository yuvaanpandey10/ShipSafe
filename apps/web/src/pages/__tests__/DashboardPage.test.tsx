import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../../api/client";
import DashboardPage from "../DashboardPage";

vi.mock("../../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api/client")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getRepositories: vi.fn(),
      getReleaseHistory: vi.fn(),
      selectRepository: vi.fn(),
      getCommitAnalysis: vi.fn(),
      proposeVersion: vi.fn(),
      generateChangelog: vi.fn(),
    },
  };
});

vi.mock("../../components/GuidedReleaseReview", () => ({
  default: ({ onPublished }: { onPublished: (release: { tag: string }) => void }) => (
    <button type="button" onClick={() => onPublished({ tag: "v0.1.0" })}>
      Complete publish
    </button>
  ),
}));

describe("DashboardPage GitHub repository connection", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(api.getRepositories).mockReset();
    vi.mocked(api.getReleaseHistory).mockReset();
    vi.mocked(api.selectRepository).mockReset();
    vi.mocked(api.getCommitAnalysis).mockReset();
    vi.mocked(api.proposeVersion).mockReset();
    vi.mocked(api.generateChangelog).mockReset();
    vi.mocked(api.getReleaseHistory).mockResolvedValue({
      releases: [],
      hasMore: false,
      nextCursor: null,
    });
  });

  it("offers GitHub reconnection instead of an empty-state message for a revoked token", async () => {
    vi.mocked(api.getRepositories).mockRejectedValue(
      new ApiError("GitHub access was revoked. Sign in again.", 401, "token_revoked"),
    );

    render(
      <DashboardPage
        user={{
          id: "user-1",
          githubId: "583231",
          username: "octocat",
          avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
        }}
        onLogout={vi.fn()}
      />,
    );

    expect(await screen.findByRole("link", { name: "Reconnect GitHub" })).toHaveAttribute(
      "href",
      "/auth/github",
    );
    expect(screen.getByRole("alert")).toHaveTextContent("GitHub authorization needs to be renewed");
    expect(screen.queryByText("No repositories found")).not.toBeInTheDocument();
  });

  it("shows the empty state only after a successful empty repository response", async () => {
    vi.mocked(api.getRepositories).mockResolvedValue({ repositories: [] });

    render(
      <DashboardPage
        user={{
          id: "user-1",
          githubId: "583231",
          username: "octocat",
          avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
        }}
        onLogout={vi.fn()}
      />,
    );

    expect(await screen.findByText("No repositories found")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });


  it("restores the active repository after an ordinary page reload", async () => {
    const repository = {
      githubRepoId: "123",
      fullName: "octocat/app",
      defaultBranch: "main",
      selected: true,
    };
    vi.mocked(api.getRepositories).mockResolvedValue({ repositories: [repository] });
    vi.mocked(api.selectRepository).mockResolvedValue(repository);
    const user = {
      id: "user-1",
      githubId: "583231",
      username: "octocat",
      avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
    };
    const firstRender = render(<DashboardPage user={user} onLogout={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Select repository" }));
    expect(await screen.findByText("Selected repository")).toBeInTheDocument();
    firstRender.unmount();
    render(<DashboardPage user={user} onLogout={vi.fn()} />);
    expect(await screen.findByText("Selected repository")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Currently selected" })).toBeDisabled();
  });

  it("clears the active repository after publishing", async () => {
    const repository = {
      githubRepoId: "123",
      fullName: "octocat/app",
      defaultBranch: "main",
      selected: true,
    };
    vi.mocked(api.getRepositories).mockResolvedValue({ repositories: [repository] });
    vi.mocked(api.selectRepository).mockResolvedValue(repository);
    vi.mocked(api.getCommitAnalysis).mockResolvedValue({
      repository,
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
    });
    vi.mocked(api.proposeVersion).mockResolvedValue({
      version: "0.1.0",
      tag: "v0.1.0",
      bump: "first_release",
      reason: "First release",
    });
    vi.mocked(api.generateChangelog).mockResolvedValue({ markdown: "Initial release" });

    render(
      <DashboardPage
        user={{
          id: "user-1",
          githubId: "583231",
          username: "octocat",
          avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
        }}
        onLogout={vi.fn()}
      />,
    );

    const selectButton = await screen.findByRole("button", { name: "Select repository" });
    expect(screen.queryByText("Selected repository")).not.toBeInTheDocument();
    fireEvent.click(selectButton);
    expect(await screen.findByText("Selected repository")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Analyze commits" }));
    fireEvent.click(await screen.findByRole("button", { name: "Complete publish" }));

    expect(await screen.findByText("Release published successfully")).toBeInTheDocument();
    expect(screen.queryByText("Selected repository")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select repository" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View GitHub release" })).toHaveAttribute(
      "href",
      "https://github.com/octocat/app/releases/tag/v0.1.0",
    );
  });
});
