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
    window.history.replaceState(null, "", "/repositories");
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

  it("restores a manually selected repository after an ordinary page reload", async () => {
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
    expect(window.localStorage.getItem("shipsafe.activeRepositoryId:user-1")).toBe("123");
    firstRender.unmount();

    render(<DashboardPage user={user} onLogout={vi.fn()} />);
    expect(await screen.findByText("Selected repository")).toBeInTheDocument();
    expect(screen.getByText("octocat/app")).toBeInTheDocument();
  });

  it("allows the user to unselect a mistakenly selected repository", async () => {
    const repository = {
      githubRepoId: "123",
      fullName: "octocat/app",
      defaultBranch: "main",
      selected: true,
    };
    const user = {
      id: "user-1",
      githubId: "583231",
      username: "octocat",
      avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
    };
    window.localStorage.setItem("shipsafe.activeRepositoryId:user-1", "123");
    vi.mocked(api.getRepositories).mockResolvedValue({ repositories: [repository] });
    vi.mocked(api.selectRepository).mockResolvedValue(repository);
    window.history.replaceState(null, "", "/repositories");

    render(<DashboardPage user={user} onLogout={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Select repository" }));
    fireEvent.click(screen.getAllByRole("link", { name: "Repositories" })[0]!);
    fireEvent.click(await screen.findByRole("button", { name: "Unselect repository" }));

    expect(screen.queryByText("Selected repository")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select repository" })).toBeInTheDocument();
    expect(window.localStorage.getItem("shipsafe.activeRepositoryId:user-1")).toBeNull();
  });

  it("restores the analyzed commit history after a page reload", async () => {
    const repository = {
      githubRepoId: "123",
      fullName: "octocat/app",
      defaultBranch: "main",
      selected: true,
    };
    const user = {
      id: "user-1",
      githubId: "583231",
      username: "octocat",
      avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
    };
    const analysis = {
      repository,
      latestReleaseTag: null,
      latestCommitSha: "a".repeat(40),
      commits: [
        {
          sha: "a".repeat(40),
          message: "feat: keep history after reload",
          authorName: "Octocat",
          authoredAt: "2026-12-18T00:00:00.000Z",
          url: "https://github.com/octocat/app/commit/" + "a".repeat(40),
          header: "feat: keep history after reload",
          compliance: "conventional",
          parseStatus: "valid",
          type: "feat",
          scope: null,
          description: "keep history after reload",
          isBreaking: false,
          breakingChangeDescriptions: [],
          reason: null,
        },
      ],
      summary: {
        total: 1,
        conventional: 1,
        nonConventional: 0,
        compliancePercent: 100,
        breaking: 0,
      },
      truncated: false,
      totalAvailable: 1,
    };
    window.localStorage.setItem("shipsafe.activeRepositoryId:user-1", "123");
    window.localStorage.setItem("shipsafe.commitAnalysis:user-1:123", JSON.stringify(analysis));
    vi.mocked(api.getRepositories).mockResolvedValue({ repositories: [repository] });
    vi.mocked(api.selectRepository).mockResolvedValue(repository);
    window.history.replaceState(null, "", "/repositories");

    render(<DashboardPage user={user} onLogout={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Select repository" }));
    expect(await screen.findByText("feat: keep history after reload")).toBeInTheDocument();
    expect(screen.getByText("Commits")).toBeInTheDocument();
    expect(api.getCommitAnalysis).not.toHaveBeenCalled();
  });

  it("restores the version proposal and changelog draft after a page reload", async () => {
    const repository = {
      githubRepoId: "123",
      fullName: "octocat/app",
      defaultBranch: "main",
      selected: true,
    };
    const user = {
      id: "user-1",
      githubId: "583231",
      username: "octocat",
      avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
    };
    const analysis = {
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
    };
    window.localStorage.setItem("shipsafe.activeRepositoryId:user-1", "123");
    window.localStorage.setItem("shipsafe.commitAnalysis:user-1:123", JSON.stringify(analysis));
    window.localStorage.setItem(
      "shipsafe.releaseWorkspace:user-1:123",
      JSON.stringify({
        githubRepoId: "123",
        latestCommitSha: "a".repeat(40),
        versionProposal: {
          version: "1.0.0",
          tag: "v1.0.0",
          bump: "first_release",
          reason: "Stable first release",
        },
        versionOverride: "1.0.0",
        versionTag: "v1.0.0",
        generatedChangelog: "# Generated release notes",
        changelogText: "# My edited release notes",
        changelogEdited: true,
        firstReleaseBaseline: "1.0.0",
      }),
    );
    vi.mocked(api.getRepositories).mockResolvedValue({ repositories: [repository] });
    vi.mocked(api.selectRepository).mockResolvedValue(repository);
    window.history.replaceState(null, "", "/repositories");

    render(<DashboardPage user={user} onLogout={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Select repository" }));
    expect(await screen.findByText("Suggested version")).toBeInTheDocument();
    expect(screen.getByText("1.0.0", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Editable changelog Markdown" })).toHaveValue(
      "# My edited release notes",
    );
    expect(screen.getByText("Release tag: v1.0.0")).toBeInTheDocument();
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
