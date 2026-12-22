export interface User {
  id: string;
  githubId: string;
  username: string;
  avatarUrl: string;
}

export interface CommitAnalysis {
  repository: { githubRepoId: string; fullName: string; defaultBranch: string };
  latestReleaseTag: string | null;
  latestCommitSha: string;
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

export interface ReleaseHistoryItem {
  id: string;
  githubRepoId: string;
  repositoryName: string;
  status:
    "REVIEW" | "PUBLISHING" | "TAG_CREATED" | "PUBLISHED" | "BLOCKED" | "FAILED" | "CANCELLED";
  version: string;
  tag: string;
  targetCommitSha: string;
  createdAt: string;
  publishedAt: string | null;
  archivedAt: string | null;
  githubReleaseUrl: string | null;
  failureStage: string | null;
  failureCode: string | null;
}

export interface ReleaseHistoryPage {
  releases: ReleaseHistoryItem[];
  hasMore: boolean;
  nextCursor: string | null;
}

export interface ReleaseDetail {
  id: string;
  githubRepoId: string;
  status: ReleaseHistoryItem["status"];
  releaseBranch: string;
  targetCommitSha: string;
  version: string;
  tag: string;
  changelog: string;
  readinessSnapshot: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  tagCreatedAt: string | null;
  publishedAt: string | null;
  failureStage: string | null;
  failureCode: string | null;
}

export interface ReadinessCheck {
  id: string;
  status: "pass" | "fail" | "warn";
  severity: "blocking" | "warning";
  message: string;
  acknowledgmentRequired: boolean;
}

export interface ReadinessResult {
  repository: {
    githubRepoId: string;
    fullName: string;
    defaultBranch: string;
  };
  checks: ReadinessCheck[];
  summary: {
    canPublish: boolean;
    blockingFailures: string[];
    acknowledgmentRequiredWarnings: string[];
    requiresAcknowledgment: boolean;
  };
}

export interface ReadinessInput {
  githubRepoId: string;
  releaseBranch: string;
  releaseCommitSha: string;
  proposedTag: string;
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

let activeApiRequests = 0;

function publishApiRequestCount() {
  window.dispatchEvent(
    new CustomEvent("shipsafe:api-request-count", { detail: activeApiRequests }),
  );
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  activeApiRequests += 1;
  publishApiRequestCount();

  try {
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

      if (error.error?.code === "token_revoked" && typeof window !== "undefined") {
        window.dispatchEvent(new Event("shipsafe:github-reconnect-required"));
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
  } finally {
    activeApiRequests = Math.max(0, activeApiRequests - 1);
    publishApiRequestCount();
  }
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
      body: JSON.stringify({
        commits: commits.map(
          ({
            sha,
            url,
            header,
            type,
            description,
            compliance,
            isBreaking,
            breakingChangeDescriptions,
          }) => ({
            sha,
            url: url.slice(0, 300),
            header: header.slice(0, 200),
            type,
            description: description?.slice(0, 300) ?? null,
            compliance,
            isBreaking,
            breakingChangeDescriptions: breakingChangeDescriptions
              .slice(0, 3)
              .map((item) => item.slice(0, 300)),
          }),
        ),
      }),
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

  getReadiness: (input: ReadinessInput) => {
    const params = new URLSearchParams({
      githubRepoId: input.githubRepoId,
      releaseBranch: input.releaseBranch,
      releaseCommitSha: input.releaseCommitSha,
      proposedTag: input.proposedTag,
    });
    return request<ReadinessResult>(`/api/readiness?${params.toString()}`);
  },

  recheckReadiness: (input: ReadinessInput) =>
    request<ReadinessResult>("/api/readiness/recheck", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  createReleaseDraft: (input: {
    githubRepoId: string;
    idempotencyKey: string;
    releaseBranch: string;
    targetCommitSha: string;
    version: string;
    tag: string;
    changelog: string;
    readinessSnapshot: ReadinessResult;
  }) =>
    request<ReleaseDetail>("/api/releases", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  publishRelease: (releaseId: string, acknowledgedWarningIds: string[]) =>
    request<ReleaseDetail>(`/api/releases/${encodeURIComponent(releaseId)}/publish`, {
      method: "POST",
      body: JSON.stringify({ confirmed: true, acknowledgedWarningIds }),
    }),

  getReleaseHistory: (
    input: {
      githubRepoId?: string;
      limit?: number;
      cursor?: string;
      includeArchived?: boolean;
    } = {},
  ) => {
    const params = new URLSearchParams();
    if (input.githubRepoId) params.set("githubRepoId", input.githubRepoId);
    if (input.limit !== undefined) params.set("limit", String(input.limit));
    if (input.cursor) params.set("cursor", input.cursor);
    if (input.includeArchived) params.set("includeArchived", "true");
    const suffix = params.size > 0 ? `?${params.toString()}` : "";
    return request<ReleaseHistoryPage>(`/api/releases${suffix}`);
  },

  getRelease: (releaseId: string) =>
    request<ReleaseDetail>(`/api/releases/${encodeURIComponent(releaseId)}`),

  deleteReleaseDraft: (releaseId: string) =>
    request<void>(`/api/releases/${encodeURIComponent(releaseId)}`, {
      method: "DELETE",
    }),

  deleteAllReleaseDrafts: () =>
    request<{ deletedCount: number }>("/api/releases/drafts", {
      method: "DELETE",
    }),

  archivePublishedRelease: (releaseId: string) =>
    request<void>(`/api/releases/${encodeURIComponent(releaseId)}/archive`, {
      method: "POST",
    }),

  restorePublishedRelease: (releaseId: string) =>
    request<void>(`/api/releases/${encodeURIComponent(releaseId)}/restore`, {
      method: "POST",
    }),

  deleteReleaseHistoryRecord: (releaseId: string) =>
    request<void>(`/api/releases/${encodeURIComponent(releaseId)}`, {
      method: "DELETE",
    }),

  clearEligibleReleaseHistory: () =>
    request<{ deletedCount: number }>("/api/releases/history", {
      method: "DELETE",
    }),

  logout: () =>
    request<void>("/auth/logout", {
      method: "POST",
    }),
};
