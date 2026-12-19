import { useEffect, useState } from "react";
import {
  api,
  type CommitAnalysis,
  type ReleaseDetail,
  type ReleaseHistoryItem,
} from "../api/client";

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
  onResumeReview?: (input: {
    release: ReleaseDetail;
    analysis: CommitAnalysis;
  }) => void | Promise<void>;
}

export default function ReleaseHistory({
  view = "history",
  repositoryId,
  refreshKey = 0,
  onResumeReview = () => undefined,
}: ReleaseHistoryProps) {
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
  const [resumeLoading, setResumeLoading] = useState(false);
  const [resumeError, setResumeError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deletingAll, setDeletingAll] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const managingHistory = view === "manage-history" || view === "archived";
  const showArchived = view === "archived";
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [deletingHistory, setDeletingHistory] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    api
      .getReleaseHistory({
        limit: 20,
        ...(repositoryId ? { githubRepoId: repositoryId } : {}),
        ...(showArchived ? { includeArchived: true } : {}),
      })
      .then((page) => {
        if (!active) return;
        setItems(page.releases);
        setCursor(page.nextCursor);
        setHasMore(page.hasMore);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not load release history.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [repositoryId, refreshKey, reloadKey, showArchived]);

  async function openRelease(id: string) {
    setSelectedId(id);
    setDetail(null);
    setResumeError(null);
    setDetailError(null);
    setDetailLoading(true);

    try {
      setDetail(await api.getRelease(id));
    } catch (cause) {
      setDetailError(cause instanceof Error ? cause.message : "Could not load this release.");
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
  }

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
      if (selectedId === item.id) {
        setSelectedId(null);
        setDetail(null);
        setDetailError(null);
      }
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
      if (detail?.status === "REVIEW") {
        setSelectedId(null);
        setDetail(null);
        setDetailError(null);
      }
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
      if (selectedId === item.id) {
        setSelectedId(null);
        setDetail(null);
        setDetailError(null);
      }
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
      setSelectedId(null);
      setDetail(null);
      setDetailError(null);
      setReloadKey((value) => value + 1);
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : "Could not clear release history.");
    } finally {
      setDeletingHistory(false);
    }
  }

  const selectedItem = items.find((item) => item.id === selectedId);
  const displayedItems = items.filter((item) => {
    if (view === "drafts") return item.status === "REVIEW";
    if (view === "archived") return item.archivedAt !== null;
    if (view === "history") return item.status === "PUBLISHED" && item.archivedAt === null;
    return item.archivedAt === null;
  });

  async function resumeRelease(savedRelease: ReleaseDetail) {
    if (resumeLoading) return;
    setResumeLoading(true);
    setResumeError(null);
    try {
      const currentAnalysis = await api.getCommitAnalysis(savedRelease.githubRepoId);
      await onResumeReview({ release: savedRelease, analysis: currentAnalysis });
      setSelectedId(null);
      setDetail(null);
    } catch (cause) {
      setResumeError(
        cause instanceof Error
          ? cause.message
          : "Could not load the current repository state for this saved release.",
      );
    } finally {
      setResumeLoading(false);
    }
  }

  const resumableStatuses: ReleaseHistoryItem["status"][] = [
    "REVIEW",
    "PUBLISHING",
    "TAG_CREATED",
    "FAILED",
  ];
  const resumable = detail !== null && resumableStatuses.includes(detail.status);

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
        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <div className="min-w-0">
            <ul
              className="divide-y divide-slate-800 rounded-xl border border-slate-800"
              aria-label="Release history list"
            >
              {displayedItems.map((item) => (
                <li key={item.id}>
                  <div className="flex items-stretch">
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
                          {item.archivedAt ? "Archived" : statusLabel(item.status)}
                        </span>
                      </span>
                      <span className="mt-1 block truncate text-sm text-slate-400">
                        {item.repositoryName}
                      </span>
                      <span className="mt-1 block text-xs text-slate-500">
                        {formatDate(item.publishedAt ?? item.createdAt)}
                      </span>
                    </button>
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
                    <dd className="break-all font-mono text-xs">{detail.targetCommitSha}</dd>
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

                {resumable && (
                  <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-4">
                    <p className="text-sm text-slate-300">
                      Resume this exact saved release intent. ShipSafe will re-check the current
                      branch and readiness; warning acknowledgments and confirmation must be
                      completed again.
                    </p>
                    <button
                      type="button"
                      onClick={() => void resumeRelease(detail)}
                      disabled={resumeLoading}
                      className="mt-3 rounded-lg bg-cyan-400 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {resumeLoading ? "Loading saved review..." : "Resume review"}
                    </button>
                    {resumeLoading && (
                      <p role="status" className="mt-3 text-sm text-slate-400">
                        Loading current repository state...
                      </p>
                    )}
                    {resumeError && (
                      <p role="alert" className="mt-3 text-sm text-red-200">
                        {resumeError}
                      </p>
                    )}
                  </div>
                )}

                {(detail.status === "BLOCKED" || detail.status === "CANCELLED") && (
                  <p
                    role="status"
                    className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100"
                  >
                    This attempt is {detail.status.toLowerCase()} and is terminal. Select its
                    repository in the dashboard and run a new analysis to create a new review.
                  </p>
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
