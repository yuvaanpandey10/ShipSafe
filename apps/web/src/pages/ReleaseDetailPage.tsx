import { useEffect, useState } from "react";
import { api, type ReleaseDetail, type ReleaseHistoryItem } from "../api/client";
import ThemeToggle from "../components/ThemeToggle";

function formatDate(value: string | null): string {
  if (value === null) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unknown date"
    : date.toLocaleString("en-US", { timeZone: "UTC" });
}

function statusLabel(status: ReleaseHistoryItem["status"]): string {
  return status
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function ReleaseDetailPage({
  releaseId,
  initialRelease,
  initialError,
}: {
  releaseId: string;
  initialRelease?: ReleaseDetail;
  initialError?: string | null;
}) {
  const [release, setRelease] = useState<ReleaseDetail | null>(initialRelease ?? null);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [loading, setLoading] = useState(initialRelease === undefined && initialError === undefined);

  useEffect(() => {
    if (initialRelease !== undefined || initialError !== undefined) return;
    let active = true;

    void api
      .getRelease(releaseId)
      .then((detail) => {
        if (active) setRelease(detail);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not load this release.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [releaseId, initialRelease, initialError]);

  const resumable =
    release !== null && ["REVIEW", "PUBLISHING", "TAG_CREATED", "FAILED"].includes(release.status);

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/70">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <ThemeToggle />
          <a href="/" className="text-sm text-cyan-300 hover:text-cyan-200">
            Back to dashboard
          </a>
        </div>
      </header>

      <div className="mx-auto max-w-4xl px-6 py-12">
        <p className="text-sm font-medium uppercase tracking-wider text-cyan-400">
          YOUR WORKSPACE
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">Release details</h1>

        {loading ? (
          <p role="status" className="mt-6 text-slate-400">
            Loading release details...
          </p>
        ) : error ? (
          <section
            role="alert"
            className="mt-6 rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-red-200"
          >
            <p>{error}</p>
            <a className="mt-3 inline-block underline" href="/">
              Return to dashboard
            </a>
          </section>
        ) : release ? (
          <section className="mt-6 space-y-6 rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-cyan-300">
                {statusLabel(release.status)}
              </p>
              <h2 className="mt-1 break-words text-2xl font-bold">
                {release.version} <span className="text-slate-400">({release.tag})</span>
              </h2>
              <p className="mt-1 text-sm text-slate-400">Repository ID: {release.githubRepoId}</p>
            </div>

            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Branch</dt>
                <dd className="break-words">{release.releaseBranch}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Target commit</dt>
                <dd className="break-all font-mono text-xs">{release.targetCommitSha}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Created</dt>
                <dd>{formatDate(release.createdAt)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Confirmed</dt>
                <dd>{formatDate(release.confirmedAt)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Tag created</dt>
                <dd>{formatDate(release.tagCreatedAt)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Published</dt>
                <dd>{formatDate(release.publishedAt)}</dd>
              </div>
            </dl>

            {release.failureCode && (
              <div
                role="status"
                className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100"
              >
                <p className="font-semibold">Publishing needs attention</p>
                <p className="mt-1">
                  Stage: {release.failureStage ?? "Unknown"} · Code: {release.failureCode}
                </p>
              </div>
            )}

            {resumable && (
              <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-4">
                <p className="text-sm text-slate-300">
                  Resume this saved release intent. ShipSafe will re-check the current branch and
                  readiness; warning acknowledgments and confirmation must be completed again.
                </p>
                <a
                  href={`/?resumeReleaseId=${encodeURIComponent(release.id)}`}
                  className="mt-3 inline-block rounded-lg bg-cyan-400 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-cyan-300"
                >
                  Resume review
                </a>
              </div>
            )}

            {(release.status === "BLOCKED" || release.status === "CANCELLED") && (
              <p
                role="status"
                className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100"
              >
                This attempt is {release.status.toLowerCase()} and is terminal. Select its
                repository in the dashboard and run a new analysis to create a new review.
              </p>
            )}

            <div>
              <h3 className="font-semibold">Saved changelog</h3>
              <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-950 p-4 text-sm text-slate-300">
                {release.changelog || "No changelog was saved."}
              </pre>
            </div>

            <div>
              <h3 className="font-semibold">Readiness snapshot</h3>
              <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-950 p-4 text-xs text-slate-300">
                {JSON.stringify(release.readinessSnapshot, null, 2)}
              </pre>
            </div>
          </section>
        ) : null}
      </div>

      <footer className="border-t border-slate-800 bg-slate-900/50">
        <div className="mx-auto max-w-4xl px-6 py-6 text-sm text-slate-500">
          © {new Date().getFullYear()} ShipSafe · Safer releases, with you in control.
        </div>
      </footer>
    </main>
  );
}
