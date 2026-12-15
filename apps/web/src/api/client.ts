export interface User {
  id: string;
  githubId: string;
  username: string;
  avatarUrl: string;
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
