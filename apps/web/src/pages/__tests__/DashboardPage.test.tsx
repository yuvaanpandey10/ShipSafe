import { render, screen } from "@testing-library/react";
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
    },
  };
});

describe("DashboardPage GitHub repository connection", () => {
  beforeEach(() => {
    vi.mocked(api.getRepositories).mockReset();
    vi.mocked(api.getReleaseHistory).mockReset();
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
    expect(screen.getByRole("alert")).toHaveTextContent(
      "GitHub authorization needs to be renewed",
    );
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
});
