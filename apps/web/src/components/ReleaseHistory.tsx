import { useCallback, useEffect, useRef, useState } from "react";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import { useQuery } from "@tanstack/react-query";
import { api, type ReleaseHistoryItem } from "../api/client";

function formatDate(value: string | null): string {
  if (value === null) return "Not published";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown date" : date.toLocaleString();
}

function archiveActionLabel(item: ReleaseHistoryItem): "Archive" | "Restore" {
  return item.archivedAt === null ? "Archive" : "Restore";
}

function statusLabel(status: ReleaseHistoryItem["status"]): string {
  return status
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export type ReleaseHistoryView = "history" | "manage-history" | "drafts" | "archived";

interface ReleaseHistoryProps {
  view?: ReleaseHistoryView;
  repositoryId?: string;
  refreshKey?: number;
}

export default function ReleaseHistory({
  view = "history",
  repositoryId,
  refreshKey = 0,
}: ReleaseHistoryProps) {
  const [items, setItems] = useState<ReleaseHistoryItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deletingAll, setDeletingAll] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const managingHistory = view === "manage-history" || view === "archived";
  const showArchived = view === "archived";
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [deletingHistory, setDeletingHistory] = useState(false);

  const historyQuery = useQuery({
    queryKey: ["release-history", repositoryId ?? null, showArchived, refreshKey, reloadKey],
    queryFn: () =>
      api.getReleaseHistory({
        limit: 20,
        ...(repositoryId ? { githubRepoId: repositoryId } : {}),
        ...(showArchived ? { includeArchived: true } : {}),
      }),
    staleTime: 30_000,
  });
  const loading = historyQuery.isLoading;

  useEffect(() => {
    if (historyQuery.data) {
      setItems(historyQuery.data.releases);
      setCursor(historyQuery.data.nextCursor);
      setHasMore(historyQuery.data.hasMore);
      setError(null);
    }
    if (historyQuery.error) {
      setError(
        historyQuery.error instanceof Error
          ? historyQuery.error.message
          : "Could not load release history.",
      );
    }
  }, [historyQuery.data, historyQuery.error]);

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);

    try {
      const page = await api.getReleaseHistory({
        limit: 20,
        cursor,
        ...(repositoryId ? { githubRepoId: repositoryId } : {}),
        ...(showArchived ? { includeArchived: true } : {}),
      });
      setItems((current) => [...current, ...page.releases]);
      setCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load more releases.");
    } finally {
      setLoadingMore(false);
    }
  }, [cursor, loadingMore, repositoryId, showArchived]);

  async function deleteDraft(item: ReleaseHistoryItem) {
    if (item.status !== "REVIEW" || deletingId !== null) return;
    if (
      !window.confirm(
        `Delete saved draft ${item.version} (${item.tag})? This cannot be undone. Published releases and GitHub tags are not affected.`,
      )
    )
      return;
    setDeletingId(item.id);
    setDeleteError(null);
    try {
      await api.deleteReleaseDraft(item.id);
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      setReloadKey((value) => value + 1);
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : "Could not delete this draft.");
    } finally {
      setDeletingId(null);
    }
  }

  async function deleteAllDrafts() {
    if (!items.some((item) => item.status === "REVIEW") || deletingAll) return;
    if (
      !window.confirm(
        "Delete all saved review drafts across all repositories? Published releases, GitHub tags, and in-progress attempts will not be affected.",
      )
    )
      return;
    setDeletingAll(true);
    setDeleteError(null);
    try {
      await api.deleteAllReleaseDrafts();
      setItems((current) => current.filter((item) => item.status !== "REVIEW"));
      setReloadKey((value) => value + 1);
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : "Could not delete saved drafts.");
    } finally {
      setDeletingAll(false);
    }
  }

  async function updatePublishedArchive(item: ReleaseHistoryItem, action: "archive" | "restore") {
    if (item.status !== "PUBLISHED" || archivingId !== null) return;
    const verb = action === "archive" ? "Archive" : "Restore";
    if (
      !window.confirm(
        `${verb} ${item.version} (${item.tag}) in ShipSafe history? This does not change the GitHub release or tag.`,
      )
    )
      return;
    setArchivingId(item.id);
    setDeleteError(null);
    try {
      if (action === "archive") await api.archivePublishedRelease(item.id);
      else await api.restorePublishedRelease(item.id);
      setItems((current) =>
        current.map((entry) =>
          entry.id === item.id
            ? { ...entry, archivedAt: action === "archive" ? new Date().toISOString() : null }
            : entry,
        ),
      );
      setReloadKey((value) => value + 1);
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : `Could not ${action} this release.`);
    } finally {
      setArchivingId(null);
    }
  }

  async function deletePublishedHistory(item: ReleaseHistoryItem) {
    if (item.status !== "PUBLISHED" || deletingHistory) return;
    if (
      !window.confirm(
        `Permanently delete ${item.version} (${item.tag}) from ShipSafe history? The GitHub Release, tag, repository, and source code will NOT be deleted. This cannot be undone.`,
      )
    )
      return;
    setDeletingHistory(true);
    setDeleteError(null);
    try {
      await api.deleteReleaseHistoryRecord(item.id);
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      setReloadKey((value) => value + 1);
    } catch (cause) {
      setDeleteError(
        cause instanceof Error ? cause.message : "Could not delete this history record.",
      );
    } finally {
      setDeletingHistory(false);
    }
  }

  async function clearEligibleHistory() {
    if (deletingHistory || deletingAll) return;
    if (
      !window.confirm(
        "Permanently clear all your saved review drafts and published history records across every repository? In-progress or recoverable attempts are protected. GitHub Releases, tags, repositories, and source code will NOT be deleted. This cannot be undone.",
      )
    )
      return;
    setDeletingHistory(true);
    setDeleteError(null);
    try {
      await api.clearEligibleReleaseHistory();
      setItems((current) =>
        current.filter((item) => item.status !== "REVIEW" && item.status !== "PUBLISHED"),
      );
      setReloadKey((value) => value + 1);
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : "Could not clear release history.");
    } finally {
      setDeletingHistory(false);
    }
  }

  const loadMoreSentinel = useRef<HTMLDivElement | null>(null);
  const [historyListRef] = useAutoAnimate<HTMLUListElement>({ duration: 180, easing: "ease-out" });

  useEffect(() => {
    const sentinel = loadMoreSentinel.current;
    if (!sentinel || !hasMore || loading || loadingMore) return;
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadMore();
        }
      },
      { rootMargin: "240px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loading, loadingMore, loadMore]);

  const displayedItems = items.filter((item) => {
    if (view === "drafts") return item.status === "REVIEW";
    if (view === "archived") return item.archivedAt !== null;
    if (view === "history") return item.status === "PUBLISHED" && item.archivedAt === null;
    return item.archivedAt === null;
  });

  return (
    <section
      id="release-history"
      aria-labelledby="release-history-title"
      className="mb-8 rounded-2xl border border-slate-800 bg-slate-900/50 p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="release-history-title" className="text-lg font-semibold">
            {view === "history"
              ? "Published history"
              : view === "manage-history"
                ? "Manage history"
                : view === "drafts"
                  ? "Drafts"
                  : "Archived"}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            {view === "archived"
              ? "Archived published releases, kept separate from your active history."
              : view === "drafts"
                ? "Saved release drafts that you can inspect or resume."
                : view === "manage-history"
                  ? "Archive, restore, or permanently remove eligible ShipSafe history records."
                  : "Published releases across your connected repositories."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setReloadKey((value) => value + 1)}
            className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300 hover:border-slate-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400"
          >
            Refresh history
          </button>
        </div>
      </div>

      {deleteError && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200"
        >
          {deleteError}
        </p>
      )}

      {managingHistory && (
        <div
          id="release-history-management"
          className="mt-4 rounded-xl border border-slate-700 bg-slate-950/60 p-4"
        >
          <h3 className="font-semibold text-slate-100">Manage saved history</h3>
          <p className="mt-1 text-sm text-slate-400">
            Archive published records to hide them from the normal history view, or permanently
            remove their ShipSafe history. These actions never delete GitHub Releases or tags.
            In-progress and recoverable attempts remain protected.
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              {items.filter((item) => item.status === "REVIEW").length} saved drafts ·{" "}
              {items.filter((item) => item.status === "PUBLISHED").length} published records on this
              page
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void clearEligibleHistory()}
                disabled={deletingHistory || deletingAll}
                className="rounded-lg border border-red-500/40 px-3 py-2 text-xs text-red-200 hover:border-red-400 disabled:opacity-50"
              >
                {deletingHistory ? "Cleaning history..." : "Clear eligible history"}
              </button>
            </div>
            {items.some((item) => item.status === "REVIEW") && (
              <button
                type="button"
                onClick={() => void deleteAllDrafts()}
                disabled={deletingAll || deletingId !== null || deletingHistory}
                className="rounded-lg border border-red-500/40 px-3 py-2 text-sm text-red-200 hover:border-red-400 disabled:opacity-50"
              >
                {deletingAll ? "Deleting drafts..." : "Delete all drafts"}
              </button>
            )}
          </div>
        </div>
      )}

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
        <div role="status" aria-label="Loading release history" className="mt-5 space-y-3">
          <span className="sr-only">Loading release history...</span>
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="rounded-xl border border-slate-800 bg-slate-950/40 p-4">
              <div className="flex items-center justify-between gap-4">
                <div className="loading-skeleton h-4 w-28" />
                <div className="loading-skeleton h-3 w-16" />
              </div>
              <div className="loading-skeleton mt-3 h-3 w-2/5" />
              <div className="loading-skeleton mt-2 h-3 w-1/4" />
            </div>
          ))}
        </div>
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
      ) : displayedItems.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-slate-700 px-5 py-10 text-center">
          <h3 className="font-semibold">
            {view === "archived"
              ? "No archived releases"
              : view === "drafts"
                ? "No saved drafts"
                : view === "history"
                  ? "No published releases"
                  : "No active releases"}
          </h3>
          <p className="mt-2 text-sm text-slate-400">
            {view === "archived"
              ? "Published releases you archive will appear here. You can restore them at any time."
              : view === "drafts"
                ? "Saved release drafts will appear here."
                : view === "history"
                  ? "Published releases will appear here after a successful publish."
                  : "Active published releases and saved drafts will appear here."}
          </p>
        </div>
      ) : (
        <div className="mt-5">
          <div className="min-w-0">
            <ul
              ref={historyListRef}
              className="divide-y divide-slate-800 rounded-xl border border-slate-800"
              aria-label="Release history list"
            >
              {displayedItems.map((item) => (
                <li key={item.id}>
                  <div className="flex items-stretch">
                    <a
                      href={`/releases/${encodeURIComponent(item.id)}`}
                      className={
                        "w-full p-4 text-left transition hover:bg-slate-800/70 focus-visible:outline " +
                        "focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-cyan-400"
                      }
                    >
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-100">
                          {item.version} <span className="text-slate-400">({item.tag})</span>
                        </span>
                        <span className="text-xs font-medium text-slate-300">
                          {item.archivedAt ? "Archived" : statusLabel(item.status)}
                        </span>
                      </span>
                      <span className="mt-1 block truncate text-sm text-slate-400">
                        {item.repositoryName}
                      </span>
                      <span className="mt-1 block text-xs text-slate-500">
                        {formatDate(item.publishedAt ?? item.createdAt)}
                      </span>
                    </a>
                    {managingHistory && item.status === "REVIEW" && (
                      <button
                        type="button"
                        onClick={() => void deleteDraft(item)}
                        disabled={deletingId !== null || deletingAll || deletingHistory}
                        aria-label={`Delete draft ${item.version} ${item.tag}`}
                        className="shrink-0 border-l border-slate-800 px-3 text-xs text-red-300 hover:bg-red-500/10 disabled:opacity-50"
                      >
                        {deletingId === item.id ? "Deleting..." : "Delete"}
                      </button>
                    )}
                    {managingHistory && item.status === "PUBLISHED" && (
                      <div className="flex shrink-0 flex-col border-l border-slate-800">
                        <button
                          type="button"
                          onClick={() =>
                            void updatePublishedArchive(
                              item,
                              item.archivedAt ? "restore" : "archive",
                            )
                          }
                          disabled={archivingId !== null || deletingHistory || deletingAll}
                          aria-label={`${archiveActionLabel(item)} ${item.tag}`}
                          className="px-3 py-2 text-xs text-cyan-300 hover:bg-cyan-500/10 disabled:opacity-50"
                        >
                          {archivingId === item.id ? "Saving..." : archiveActionLabel(item)}
                        </button>
                        <button
                          type="button"
                          onClick={() => void deletePublishedHistory(item)}
                          disabled={deletingHistory || archivingId !== null || deletingAll}
                          aria-label={`Delete published history ${item.version} ${item.tag}`}
                          className="border-t border-slate-800 px-3 py-2 text-xs text-red-300 hover:bg-red-500/10 disabled:opacity-50"
                        >
                          {deletingHistory ? "Deleting..." : "Delete"}
                        </button>
                      </div>
                    )}
                  </div>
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
              <>
                <div ref={loadMoreSentinel} aria-hidden="true" className="h-1" />
                <button
                  type="button"
                  onClick={() => void loadMore()}
                  disabled={loadingMore}
                  className="mt-3 w-full rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:border-slate-500 disabled:opacity-50"
                >
                  {loadingMore ? "Loading..." : "Load more releases"}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
