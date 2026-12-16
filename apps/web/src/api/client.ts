export interface User {
  id: string;
  githubId: string;
  username: string;
  avatarUrl: string;
}

export interface CommitAnalysis {
  repository: { githubRepoId: string; fullName: string; defaultBranch: string };
  latestReleaseTag: string | null;
  commits: Array<{
    sha: string;
    message: string;
    authorName: string | null;
    authoredAt: string | null;
    url: string;
    header: string;
    compliance: string;
    parseStatus: string;
    type: string | null;
    scope: string | null;
    description: string | null;
    isBreaking: boolean;
    breakingChangeDescriptions: string[];
    reason: string | null;
  }>;
  summary: {
    total: number;
    conventional: number;
    nonConventional: number;
    compliancePercent: number;
    breaking: number;
  };
  truncated: boolean;
  totalAvailable: number;
}
export interface VersionProposal {
  version: string;
  tag: string;
  bump: "major" | "minor" | "patch" | "first_release";
  reason: string;
}
export interface VersionValidation {
  valid: boolean;
  error: string | null;
  version: string;
  tag: string | null;
}

export interface ChangelogDraft {
  markdown: string;
}

export interface Repository {
  githubRepoId: string;
  fullName: string;
  defaultBranch: string;
  selected: boolean;
}

interface ApiErrorResponse {
  error?: {
    code?: string;
    message?: string;
  };
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...options,
    credentials: "same-origin",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });

  if (!response.ok) {
    let error: ApiErrorResponse = {};

    try {
      error = (await response.json()) as ApiErrorResponse;
    } catch {
      // The server did not return a JSON error body.
    }

    throw new ApiError(
      error.error?.message ?? "Something went wrong. Please try again.",
      response.status,
      error.error?.code,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export const api = {
  getMe: () => request<User>("/api/me"),
  getCommitAnalysis: (id: string) =>
    request<CommitAnalysis>("/api/commits?githubRepoId=" + encodeURIComponent(id)),
  proposeVersion: (input: {
    latestVersion: string | null;
    commits: Array<{ type: string | null; isBreaking: boolean }>;
    firstReleaseBaseline?: "0.1.0" | "1.0.0";
  }) =>
    request<VersionProposal>("/api/version-proposal", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  validateVersionOverride: (version: string, latestVersion: string | null) =>
    request<VersionValidation>("/api/version-proposal/validate", {
      method: "POST",
      body: JSON.stringify({ version, latestVersion }),
    }),

  generateChangelog: (commits: CommitAnalysis["commits"]) =>
    request<ChangelogDraft>("/api/changelog", {
      method: "POST",
      body: JSON.stringify({ commits }),
    }),

  getRepositories: (query = "") => {
    const params = new URLSearchParams();

    if (query.trim()) {
      params.set("query", query.trim());
    }

    const suffix = params.size > 0 ? `?${params.toString()}` : "";

    return request<{ repositories: Repository[] }>(`/api/repositories${suffix}`);
  },

  selectRepository: (githubRepoId: string) =>
    request<Repository>("/api/repositories/select", {
      method: "POST",
      body: JSON.stringify({ githubRepoId }),
    }),

  logout: () =>
    request<void>("/auth/logout", {
      method: "POST",
    }),
};
