import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../client";

describe("web API client", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses same-origin credentials and safely encodes repository search", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ repositories: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(api.getRepositories("  owner/repo & test  ")).resolves.toEqual({
      repositories: [],
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/repositories?query=owner%2Frepo+%26+test",
      expect.objectContaining({ credentials: "same-origin" }),
    );
  });

  it("sends JSON content type and body for write requests", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await api.selectRepository("repo-123");

    expect(fetch).toHaveBeenCalledWith(
      "/api/repositories/select",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ githubRepoId: "repo-123" }),
      }),
    );
  });

  it("converts structured API errors into ApiError instances", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: { code: "branch_moved", message: "Branch moved." },
        }),
        {
          status: 409,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );

    await expect(api.getMe()).rejects.toMatchObject({
      name: "ApiError",
      message: "Branch moved.",
      status: 409,
      code: "branch_moved",
    });
  });

  it("uses a safe fallback for non-JSON error responses", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response("upstream failure", { status: 502 }));

    await expect(api.getMe()).rejects.toMatchObject({
      name: "ApiError",
      message: "Something went wrong. Please try again.",
      status: 502,
    });
  });

  it("returns undefined for successful 204 responses", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(api.logout()).resolves.toBeUndefined();
  });
});
