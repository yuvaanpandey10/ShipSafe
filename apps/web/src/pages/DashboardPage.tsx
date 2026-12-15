import { useEffect, useState } from "react";
import { api, type Repository, type User } from "../api/client";

interface DashboardPageProps {
  user: User;
  onLogout: () => Promise<void>;
}

export default function DashboardPage({ user, onLogout }: DashboardPageProps) {
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);

      api
        .getRepositories(query)
        .then((result) => {
          if (active) {
            setRepositories(result.repositories);
          }
        })
        .catch((cause: unknown) => {
          if (active) {
            setError(cause instanceof Error ? cause.message : "Could not load your repositories.");
          }
        })
        .finally(() => {
          if (active) {
            setLoading(false);
          }
        });
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  async function handleSelect(repository: Repository) {
    setSelectingId(repository.githubRepoId);
    setError(null);

    try {
      const selected = await api.selectRepository(repository.githubRepoId);
      setRepositories((current) =>
        current.map((item) => ({
          ...item,
          selected: item.githubRepoId === selected.githubRepoId,
        })),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not select this repository.");
    } finally {
      setSelectingId(null);
    }
  }

  async function handleLogout() {
    setLoggingOut(true);
    setError(null);

    try {
      await onLogout();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign out.");
      setLoggingOut(false);
    }
  }

  const selectedRepository = repositories.find((repository) => repository.selected);

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/70">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <a href="/" className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-400/10 font-bold text-cyan-300">
              S
            </span>
            <span className="text-lg font-bold tracking-tight">ShipSafe</span>
          </a>

          <div className="flex items-center gap-4">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium">{user.username}</p>
              <p className="text-xs text-slate-500">Connected with GitHub</p>
            </div>
            <img
              src={user.avatarUrl}
              alt={`${user.username}'s GitHub avatar`}
              className="h-9 w-9 rounded-full border border-slate-700 bg-slate-800"
            />
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300 transition hover:border-slate-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loggingOut ? "Signing out..." : "Sign out"}
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="mb-10">
          <p className="text-sm font-medium text-cyan-400">YOUR WORKSPACE</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">Your repositories</h1>
          <p className="mt-3 max-w-2xl text-slate-400">
            Choose a GitHub repository to work with. ShipSafe keeps you in control of every release.
          </p>
        </div>

        {selectedRepository && (
          <section className="mb-8 rounded-xl border border-cyan-400/20 bg-cyan-400/5 p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
              Selected repository
            </p>
            <p className="mt-2 font-semibold">{selectedRepository.fullName}</p>
            <p className="mt-1 text-sm text-slate-400">
              Default branch: {selectedRepository.defaultBranch}
            </p>
          </section>
        )}

        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
          <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-lg font-semibold">GitHub repositories</h2>
              <p className="mt-1 text-sm text-slate-500">Select the repository you want to use.</p>
            </div>

            <label className="w-full sm:max-w-xs">
              <span className="sr-only">Search repositories</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search repositories..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
              />
            </label>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 flex flex-col gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200 sm:flex-row sm:items-center sm:justify-between"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setQuery((current) => `${current}`)}
                className="font-medium text-red-100 underline underline-offset-4"
              >
                Try again
              </button>
            </div>
          )}

          {loading ? (
            <div className="py-16 text-center" role="status">
              <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-slate-700 border-t-cyan-400" />
              <p className="mt-4 text-sm text-slate-400">Loading your repositories...</p>
            </div>
          ) : repositories.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 px-6 py-14 text-center">
              <div className="text-3xl text-slate-600">⌕</div>
              <h3 className="mt-3 font-semibold">
                {query ? "No matching repositories" : "No repositories found"}
              </h3>
              <p className="mt-2 text-sm text-slate-500">
                {query
                  ? "Try another search term."
                  : "No repositories are available for this GitHub account."}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-800">
              {repositories.map((repository) => (
                <div
                  key={repository.githubRepoId}
                  className="flex flex-col gap-4 py-5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate font-semibold">{repository.fullName}</h3>
                      {repository.selected && (
                        <span className="rounded-full border border-cyan-400/20 bg-cyan-400/10 px-2 py-0.5 text-xs font-medium text-cyan-300">
                          Selected
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-slate-500">
                      Default branch: {repository.defaultBranch}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleSelect(repository)}
                    disabled={repository.selected || selectingId !== null}
                    className="shrink-0 rounded-lg border border-cyan-400/30 px-4 py-2 text-sm font-medium text-cyan-300 transition hover:bg-cyan-400/10 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {selectingId === repository.githubRepoId
                      ? "Selecting..."
                      : repository.selected
                        ? "Currently selected"
                        : "Select repository"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
