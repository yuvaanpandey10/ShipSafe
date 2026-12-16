import { useEffect, useState } from "react";
import { api, type ReleaseDetail, type ReleaseHistoryItem } from "../api/client";

function formatDate(value: string | null): string {
  if (value === null) return "Not published";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown date" : date.toLocaleString();
}

function statusLabel(status: ReleaseHistoryItem["status"]): string {
  return status
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

interface ReleaseHistoryProps {
  repositoryId?: string;
}

export default function ReleaseHistory({ repositoryId }: ReleaseHistoryProps) {
  const [items, setItems] = useState<ReleaseHistoryItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ReleaseDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    api
      .getReleaseHistory({
        limit: 20,
        ...(repositoryId ? { githubRepoId: repositoryId } : {}),
      })
      .then((page) => {
        if (!active) return;
        setItems(page.releases);
        setCursor(page.nextCursor);
        setHasMore(page.hasMore);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error ? cause.message : "Could not load release history.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [repositoryId, reloadKey]);

  async function openRelease(id: string) {
    setSelectedId(id);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);

    try {
      setDetail(await api.getRelease(id));
    } catch (cause) {
      setDetailError(
        cause instanceof Error ? cause.message : "Could not load this release.",
      );
    } finally {
      setDetailLoading(false);
    }
  }

  async function loadMore() {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);

    try {
      const page = await api.getReleaseHistory({
        limit: 20,
        cursor,
        ...(repositoryId ? { githubRepoId: repositoryId } : {}),
      });
      setItems((current) => [...current, ...page.releases]);
      setCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load more releases.",
      );
    } finally {
      setLoadingMore(false);
    }
  }

  const selectedItem = items.find((item) => item.id === selectedId);

  return (
    <section
      id="release-history"
      aria-labelledby="release-history-title"
      className="mb-8 rounded-2xl border border-slate-800 bg-slate-900/50 p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="release-history-title" className="text-lg font-semibold">
            Release history
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Previously reviewed and published releases.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setReloadKey((value) => value + 1)}
          className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300 hover:border-slate-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400"
        >
          Refresh history
        </button>
      </div>

      {error && items.length > 0 && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200"
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={() => setReloadKey((value) => value + 1)}
            className="mt-2 font-medium underline underline-offset-4"
          >
            Try again
          </button>
        </div>
      )}

      {loading ? (
        <p role="status" className="py-8 text-sm text-slate-400">
          Loading release history...
        </p>
      ) : error && items.length === 0 ? (
        <div
          role="alert"
          className="mt-5 rounded-xl border border-red-500/30 bg-red-500/10 p-5 text-sm text-red-200"
        >
          <p>Release history could not be loaded.</p>
          <button
            type="button"
            onClick={() => setReloadKey((value) => value + 1)}
            className="mt-2 font-medium underline underline-offset-4"
          >
            Try again
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-slate-700 px-5 py-10 text-center">
          <h3 className="font-semibold">No releases yet</h3>
          <p className="mt-2 text-sm text-slate-400">
            Release drafts and published releases will appear here.
          </p>
        </div>
      ) : (
        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <div className="min-w-0">
            <ul
              className="divide-y divide-slate-800 rounded-xl border border-slate-800"
              aria-label="Release history list"
            >
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => void openRelease(item.id)}
                    aria-current={selectedId === item.id ? "true" : undefined}
                    className={
                      "w-full p-4 text-left transition hover:bg-slate-800/70 focus-visible:outline " +
                      "focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-cyan-400 " +
                      (selectedId === item.id ? "bg-slate-800/70" : "")
                    }
                  >
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-100">
                        {item.version} <span className="text-slate-400">({item.tag})</span>
                      </span>
                      <span className="text-xs font-medium text-slate-300">
                        {statusLabel(item.status)}
                      </span>
                    </span>
                    <span className="mt-1 block truncate text-sm text-slate-400">
                      {item.repositoryName}
                    </span>
                    <span className="mt-1 block text-xs text-slate-500">
                      {formatDate(item.publishedAt ?? item.createdAt)}
                    </span>
                  </button>
                  {item.githubReleaseUrl && (
                    <a
                      href={item.githubReleaseUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mx-4 mb-3 inline-block text-xs text-cyan-300 underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400"
                    >
                      View GitHub release
                    </a>
                  )}
                </li>
              ))}
            </ul>
            {hasMore && (
              <button
                type="button"
                onClick={() => void loadMore()}
                disabled={loadingMore}
                className="mt-3 w-full rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:border-slate-500 disabled:opacity-50"
              >
                {loadingMore ? "Loading..." : "Load more releases"}
              </button>
            )}
          </div>

          <div
            className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/60 p-4"
            aria-live="polite"
          >
            {!selectedId ? (
              <p className="py-8 text-center text-sm text-slate-500">
                Select a release to inspect its saved details.
              </p>
            ) : detailLoading ? (
              <p role="status" className="py-8 text-sm text-slate-400">
                Loading release details...
              </p>
            ) : detailError ? (
              <div role="alert" className="text-sm text-red-200">
                <p>{detailError}</p>
                <button
                  type="button"
                  onClick={() => void openRelease(selectedId)}
                  className="mt-2 underline underline-offset-4"
                >
                  Try again
                </button>
              </div>
            ) : detail ? (
              <div className="space-y-5">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-cyan-300">
                    Release details
                  </p>
                  <h3 className="mt-1 break-words text-xl font-bold">
                    {detail.version} <span className="text-slate-400">({detail.tag})</span>
                  </h3>
                  <p className="mt-1 text-sm text-slate-400">
                    {selectedItem?.repositoryName} · {statusLabel(detail.status)}
                  </p>
                </div>

                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-slate-500">Branch</dt>
                    <dd className="break-words">{detail.releaseBranch}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Target commit</dt>
                    <dd className="break-all font-mono text-xs">
                      {detail.targetCommitSha}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Created</dt>
                    <dd>{formatDate(detail.createdAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Confirmed</dt>
                    <dd>{formatDate(detail.confirmedAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Tag created</dt>
                    <dd>{formatDate(detail.tagCreatedAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Published</dt>
                    <dd>{formatDate(detail.publishedAt)}</dd>
                  </div>
                </dl>

                {detail.failureCode && (
                  <div
                    role="status"
                    className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100"
                  >
                    <p className="font-semibold">Publishing needs attention</p>
                    <p className="mt-1">
                      Stage: {detail.failureStage ?? "Unknown"} · Code: {detail.failureCode}
                    </p>
                  </div>
                )}

                {selectedItem?.githubReleaseUrl && (
                  <a
                    href={selectedItem.githubReleaseUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block text-sm text-cyan-300 underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400"
                  >
                    Open GitHub release
                  </a>
                )}

                <div>
                  <h4 className="font-semibold">Saved changelog</h4>
                  <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-900 p-3 text-xs text-slate-300">
                    {detail.changelog || "No changelog was saved."}
                  </pre>
                </div>
                <div>
                  <h4 className="font-semibold">Readiness snapshot</h4>
                  <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-900 p-3 text-xs text-slate-300">
                    {JSON.stringify(detail.readinessSnapshot, null, 2)}
                  </pre>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
