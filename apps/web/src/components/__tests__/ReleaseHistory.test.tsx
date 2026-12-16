import { render, screen } from "@testing-library/react";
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
    },
  };
});

describe("ReleaseHistory", () => {
  beforeEach(() => {
    vi.mocked(api.getReleaseHistory).mockReset();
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

  it("announces a load failure accessibly", async () => {
    vi.mocked(api.getReleaseHistory).mockRejectedValue(new Error("Service unavailable"));

    render(<ReleaseHistory />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Release history could not be loaded",
    );

    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  });
});
