import { useEffect, useMemo, useRef, useState } from "react";
import {
  ApiError,
  api,
  type CommitAnalysis,
  type ReadinessInput,
  type ReadinessResult,
  type ReleaseDetail,
  type Repository,
} from "../api/client";

interface GuidedReleaseReviewProps {
  repository: Repository;
  analysis: CommitAnalysis;
  version: string;
  tag: string;
  changelog: string;
  onPublished: (release: ReleaseDetail) => void;
  onDraftSaved: () => void;
  onPublishingChange: (publishing: boolean) => void;
  initialRelease?: ReleaseDetail;
  githubReleaseUrl?: string | null;
}

function statusLabel(status: ReadinessResult["checks"][number]["status"]): string {
  switch (status) {
    case "pass":
      return "Passed";
    case "fail":
      return "Failed";
    case "warn":
      return "Warning";
  }
}

function readCachedReadiness(storageKey: string, repositoryId: string): ReadinessResult | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    if (
      typeof value !== "object" ||
      value === null ||
      !("repository" in value) ||
      typeof value.repository !== "object" ||
      value.repository === null ||
      !("githubRepoId" in value.repository) ||
      value.repository.githubRepoId !== repositoryId ||
      !("checks" in value) ||
      !Array.isArray(value.checks) ||
      !("summary" in value) ||
      typeof value.summary !== "object" ||
      value.summary === null ||
      !("canPublish" in value.summary) ||
      typeof value.summary.canPublish !== "boolean"
    )
      return null;
    return value as ReadinessResult;
  } catch {
    return null;
  }
}

function publishErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return "ShipSafe could not confirm the publish result. Retry safely; the saved release intent is reused.";
  }

  switch (error.code) {
    case "readiness_blocked":
      return "A blocking readiness check failed during the final server-side re-check. Nothing was published. Run analysis again before starting a new review.";
    case "branch_moved":
      return "The default branch changed after review. Nothing was published. Run analysis again to review the new commit.";
    case "tag_conflict":
      return "This tag now exists or points to a different commit. ShipSafe stopped without overwriting it.";
    case "release_conflict":
      return "A GitHub Release already exists with different content. ShipSafe stopped without changing it.";
    case "acknowledgment_required":
      return "The latest readiness check contains a warning that has not been acknowledged. Re-check readiness and review the warning.";
    case "sign_in_required":
    case "token_revoked":
      return "Your GitHub session is no longer valid. Sign in again before publishing.";
    case "github_rate_limited":
      return "GitHub is rate limiting requests. Wait before retrying; ShipSafe will safely reuse the saved release intent.";
    case "github_unavailable":
      return "GitHub is temporarily unavailable. Retry later; ShipSafe will safely reuse the saved release intent.";
    default:
      return error.message;
  }
}

function newIdempotencyKey(): string {
  return window.crypto.randomUUID();
}

function fingerprintIntent(intent: string): string {
  // This is a non-cryptographic equality fingerprint, not an authorization token.
  // The server independently compares every intent field before reusing an idempotency key.
  let hash = 0xcbf29ce484222325n;
  for (const character of intent) {
    hash ^= BigInt(character.codePointAt(0) ?? 0);
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16);
}

function readOrCreateIdempotencyKey(storageKey: string, fingerprint: string): string {
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (raw !== null) {
      const stored: unknown = JSON.parse(raw);
      if (
        typeof stored === "object" &&
        stored !== null &&
        "fingerprint" in stored &&
        stored.fingerprint === fingerprint &&
        "key" in stored &&
        typeof stored.key === "string"
      ) {
        return stored.key;
      }
    }

    const key = newIdempotencyKey();
    window.sessionStorage.setItem(storageKey, JSON.stringify({ fingerprint, key }));
    return key;
  } catch {
    // Private browsing/storage restrictions must not prevent a release attempt.
    return newIdempotencyKey();
  }
}

function clearStoredIntent(storageKey: string): void {
  try {
    window.sessionStorage.removeItem(storageKey);
  } catch {
    // Storage is a best-effort recovery aid, never a publish dependency.
  }
}

export default function GuidedReleaseReview({
  repository,
  analysis,
  version,
  tag,
  changelog,
  onPublished,
  onDraftSaved,
  onPublishingChange,
  initialRelease,
  githubReleaseUrl,
}: GuidedReleaseReviewProps) {
  const [readiness, setReadiness] = useState<ReadinessResult | null>(null);
  const [readinessIsCurrent, setReadinessIsCurrent] = useState(false);
  const [checking, setChecking] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftSaved, setDraftSaved] = useState(false);
  const [acknowledged, setAcknowledged] = useState<Set<string>>(() => new Set());
  const [confirmed, setConfirmed] = useState(false);
  const [release, setRelease] = useState<ReleaseDetail | null>(initialRelease ?? null);
  const [publishedUrl, setPublishedUrl] = useState<string | null>(
    initialRelease?.status === "PUBLISHED"
      ? (githubReleaseUrl ??
          `https://github.com/${repository.fullName}/releases/tag/${encodeURIComponent(
            initialRelease.tag,
          )}`)
      : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [needsNewReview, setNeedsNewReview] = useState(false);

  const storageKey = useMemo(
    () => `shipsafe.release-intent:${repository.githubRepoId}`,
    [repository.githubRepoId],
  );
  const intentFingerprint = useMemo(
    () =>
      fingerprintIntent(
        JSON.stringify([
          repository.githubRepoId,
          repository.defaultBranch,
          analysis.latestCommitSha,
          version,
          tag,
          changelog,
        ]),
      ),
    [
      analysis.latestCommitSha,
      changelog,
      repository.defaultBranch,
      repository.githubRepoId,
      tag,
      version,
    ],
  );
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    readOrCreateIdempotencyKey(storageKey, intentFingerprint),
  );
  const previousIntentFingerprint = useRef(intentFingerprint);

  const input = useMemo<ReadinessInput>(
    () => ({
      githubRepoId: repository.githubRepoId,
      releaseBranch: initialRelease?.releaseBranch ?? repository.defaultBranch,
      releaseCommitSha: initialRelease?.targetCommitSha ?? analysis.latestCommitSha,
      proposedTag: initialRelease?.tag ?? tag,
    }),
    [
      analysis.latestCommitSha,
      initialRelease?.releaseBranch,
      initialRelease?.targetCommitSha,
      initialRelease?.tag,
      repository.defaultBranch,
      repository.githubRepoId,
      tag,
    ],
  );

  const readinessStorageKey = `shipsafe.readiness:${repository.githubRepoId}:${input.releaseBranch}:${input.releaseCommitSha}:${input.proposedTag}`;

  useEffect(() => {
    let active = true;
    setChecking(true);
    setReadiness(readCachedReadiness(readinessStorageKey, repository.githubRepoId));
    setReadinessIsCurrent(false);
    setAcknowledged(new Set());
    setConfirmed(false);
    setRelease(initialRelease ?? null);
    setPublishedUrl(
      initialRelease?.status === "PUBLISHED"
        ? (githubReleaseUrl ??
            `https://github.com/${repository.fullName}/releases/tag/${encodeURIComponent(
              initialRelease.tag,
            )}`)
        : null,
    );
    setError(null);
    setNeedsNewReview(
      initialRelease?.status === "BLOCKED" || initialRelease?.status === "CANCELLED",
    );

    if (
      initialRelease?.status === "PUBLISHED" ||
      initialRelease?.status === "BLOCKED" ||
      initialRelease?.status === "CANCELLED"
    ) {
      setChecking(false);
      return () => {
        active = false;
      };
    }

    (initialRelease ? api.recheckReadiness(input) : api.getReadiness(input))
      .then((result) => {
        if (active) {
          setReadiness(result);
          setReadinessIsCurrent(true);
          try {
            window.localStorage.setItem(readinessStorageKey, JSON.stringify(result));
          } catch {
            // A live readiness result remains usable when browser storage is unavailable.
          }
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not check release readiness.");
        }
      })
      .finally(() => {
        if (active) setChecking(false);
      });

    return () => {
      active = false;
    };
  }, [
    analysis,
    githubReleaseUrl,
    initialRelease,
    input,
    repository.fullName,
    readinessStorageKey,
    repository.githubRepoId,
  ]);

  useEffect(() => {
    if (previousIntentFingerprint.current === intentFingerprint) return;

    previousIntentFingerprint.current = intentFingerprint;
    const nextKey = newIdempotencyKey();
    setIdempotencyKey(nextKey);
    try {
      window.sessionStorage.setItem(
        storageKey,
        JSON.stringify({ fingerprint: intentFingerprint, key: nextKey }),
      );
    } catch {
      // In-memory idempotency remains available when browser storage is disabled.
    }
    setRelease(null);
    setDraftSaved(false);
    setPublishedUrl(null);
    setConfirmed(false);
    setNeedsNewReview(false);
  }, [intentFingerprint, storageKey]);

  async function handleRecheck() {
    setChecking(true);
    setReadinessIsCurrent(false);
    setError(null);
    setAcknowledged(new Set());
    setConfirmed(false);
    try {
      const result = await api.recheckReadiness(input);
      setReadiness(result);
      setReadinessIsCurrent(true);
      try {
        window.localStorage.setItem(readinessStorageKey, JSON.stringify(result));
      } catch {
        // A live readiness result remains usable when browser storage is unavailable.
      }
    } catch (cause) {
      setReadinessIsCurrent(false);
      setError(cause instanceof Error ? cause.message : "Could not re-check release readiness.");
    } finally {
      setChecking(false);
    }
  }

  async function handleSaveDraft() {
    if (
      !readinessIsCurrent ||
      !readiness?.summary.canPublish ||
      readiness.summary.acknowledgmentRequiredWarnings.some(
        (id) => !readiness.checks.some((check) => check.id === id),
      ) ||
      !(version.trim().length > 0 && tag === `v${version}`) ||
      changelog.trim().length === 0 ||
      checking ||
      publishing ||
      savingDraft ||
      needsNewReview ||
      (initialRelease !== undefined &&
        (analysis.latestCommitSha !== initialRelease.targetCommitSha ||
          repository.defaultBranch !== initialRelease.releaseBranch))
    ) {
      return;
    }

    setSavingDraft(true);
    onPublishingChange(true);
    setError(null);

    try {
      let savedRelease = release;
      if (!savedRelease) {
        savedRelease = await api.createReleaseDraft({
          githubRepoId: repository.githubRepoId,
          idempotencyKey,
          releaseBranch: repository.defaultBranch,
          targetCommitSha: analysis.latestCommitSha,
          version,
          tag,
          changelog,
          readinessSnapshot: readiness,
        });
      }

      if (savedRelease.status === "BLOCKED" || savedRelease.status === "CANCELLED") {
        setNeedsNewReview(true);
        setError(
          "This release attempt cannot be saved. Re-analyze the repository to start a new review.",
        );
        return;
      }

      setRelease(savedRelease);
      setDraftSaved(true);
      onDraftSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this release draft.");
    } finally {
      setSavingDraft(false);
      onPublishingChange(false);
    }
  }

  async function handlePublish() {
    if (
      !readiness ||
      !readinessIsCurrent ||
      !readiness.summary.canPublish ||
      readiness.summary.acknowledgmentRequiredWarnings.some((id) => !acknowledged.has(id)) ||
      tag !== `v${version}` ||
      changelog.trim().length === 0 ||
      !confirmed ||
      needsNewReview ||
      (initialRelease !== undefined &&
        (analysis.latestCommitSha !== initialRelease.targetCommitSha ||
          repository.defaultBranch !== initialRelease.releaseBranch))
    ) {
      return;
    }

    setPublishing(true);
    onPublishingChange(true);
    setError(null);

    try {
      let savedRelease = release;
      if (!savedRelease) {
        savedRelease = await api.createReleaseDraft({
          githubRepoId: repository.githubRepoId,
          idempotencyKey,
          releaseBranch: repository.defaultBranch,
          targetCommitSha: analysis.latestCommitSha,
          version,
          tag,
          changelog,
          readinessSnapshot: readiness,
        });
        setRelease(savedRelease);
      }

      if (savedRelease.status === "PUBLISHED") {
        setRelease(savedRelease);
        setPublishedUrl(
          `https://github.com/${repository.fullName}/releases/tag/${encodeURIComponent(tag)}`,
        );
        clearStoredIntent(storageKey);
        onPublished(savedRelease);
        return;
      }

      if (savedRelease.status === "BLOCKED" || savedRelease.status === "CANCELLED") {
        clearStoredIntent(storageKey);
        setNeedsNewReview(true);
        setError(
          "This saved release attempt cannot be resumed. Re-analyze the repository to start a new review.",
        );
        return;
      }

      const result = await api.publishRelease(
        savedRelease.id,
        readiness.summary.acknowledgmentRequiredWarnings.filter((id) => acknowledged.has(id)),
      );
      setRelease(result);

      if (result.status === "PUBLISHED") {
        setPublishedUrl(
          `https://github.com/${repository.fullName}/releases/tag/${encodeURIComponent(tag)}`,
        );
        clearStoredIntent(storageKey);
        onPublished(result);
      } else {
        setError(
          "The release has not reached the published state. Review its status in release history before retrying.",
        );
      }
    } catch (cause) {
      if (
        cause instanceof ApiError &&
        [
          "readiness_blocked",
          "branch_moved",
          "tag_conflict",
          "release_conflict",
          "invalid_release_state",
        ].includes(cause.code ?? "")
      ) {
        setNeedsNewReview(true);
      }
      setError(publishErrorMessage(cause));
    } finally {
      setPublishing(false);
      onPublishingChange(false);
    }
  }

  const requiredWarningIds = readiness?.summary.acknowledgmentRequiredWarnings ?? [];
  const requiredWarnings =
    readiness?.checks.filter((check) => requiredWarningIds.includes(check.id)) ?? [];
  const allWarningsAcknowledged = requiredWarningIds.every((id) => acknowledged.has(id));
  const warningDetailsMissing = requiredWarningIds.some(
    (id) => !readiness?.checks.some((check) => check.id === id),
  );
  const versionIsConsistent = version.trim().length > 0 && tag === `v${version}`;
  const canSaveDraft =
    readinessIsCurrent &&
    readiness?.summary.canPublish === true &&
    !warningDetailsMissing &&
    versionIsConsistent &&
    changelog.trim().length > 0 &&
    !checking &&
    !publishing &&
    !savingDraft &&
    !needsNewReview &&
    release === null &&
    initialRelease === undefined;
  const canPublish =
    readinessIsCurrent &&
    readiness?.summary.canPublish === true &&
    allWarningsAcknowledged &&
    !warningDetailsMissing &&
    versionIsConsistent &&
    changelog.trim().length > 0 &&
    confirmed &&
    !checking &&
    !publishing &&
    !savingDraft &&
    !needsNewReview &&
    (initialRelease === undefined ||
      (analysis.latestCommitSha === initialRelease.targetCommitSha &&
        repository.defaultBranch === initialRelease.releaseBranch));

  return (
    <section
      aria-labelledby="guided-release-title"
      className="mb-8 rounded-2xl border border-cyan-400/30 bg-slate-900/70 p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
            Final safety review
          </p>
          <h2 id="guided-release-title" className="mt-1 text-xl font-bold">
            Review and publish
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-400">
            {initialRelease
              ? "This is the exact saved release intent. ShipSafe re-checks live readiness before any retry; you must confirm again."
              : "ShipSafe checks the exact commit and tag below. The server repeats the safety checks immediately before creating anything on GitHub."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleRecheck()}
          disabled={
            checking ||
            publishing ||
            savingDraft ||
            release?.status === "PUBLISHED" ||
            needsNewReview
          }
          className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 hover:border-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {checking ? "Checking..." : "Re-check readiness"}
        </button>
      </div>

      <dl className="mt-5 grid gap-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-slate-500">Repository</dt>
          <dd className="mt-1 break-words font-medium">{repository.fullName}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Release branch</dt>
          <dd className="mt-1 break-words font-medium">
            {initialRelease?.releaseBranch ?? repository.defaultBranch}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Version and tag</dt>
          <dd className="mt-1 font-semibold text-cyan-300">
            {version} · {tag}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Exact target commit</dt>
          <dd className="mt-1 break-all font-mono text-xs">
            {initialRelease?.targetCommitSha ?? analysis.latestCommitSha}
          </dd>
        </div>
      </dl>

      {initialRelease && (
        <details className="mt-4 rounded-xl border border-slate-800 bg-slate-950/50 p-4">
          <summary className="cursor-pointer text-sm font-semibold text-slate-200">
            Original readiness snapshot
          </summary>
          <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words text-xs text-slate-300">
            {JSON.stringify(initialRelease.readinessSnapshot, null, 2)}
          </pre>
        </details>
      )}

      <details className="mt-4 rounded-xl border border-slate-800 bg-slate-950/50 p-4">
        <summary className="cursor-pointer text-sm font-semibold text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400">
          Review release notes
        </summary>
        <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words text-xs text-slate-300">
          {changelog}
        </pre>
      </details>

      {checking && !readiness ? (
        <p role="status" className="mt-5 text-sm text-slate-300">
          Checking GitHub CI, branch, commit, tag, and release history...
        </p>
      ) : readiness ? (
        <div className="mt-5">
          {!readinessIsCurrent && (
            <p
              role="status"
              className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-100"
            >
              Showing the saved readiness snapshot for this exact commit and tag. It is not a live
              result; a successful re-check is required before saving or publishing.
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-semibold">Readiness checks</h3>
            <p
              className={
                "text-sm font-semibold " +
                (readiness.summary.canPublish ? "text-emerald-300" : "text-red-300")
              }
            >
              {readiness.summary.canPublish ? "No blocking failures" : "Publishing blocked"}
            </p>
          </div>
          <ul className="mt-3 space-y-2">
            {readiness.checks.map((check) => (
              <li key={check.id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={
                      "rounded-md border px-2 py-0.5 text-xs font-semibold " +
                      (check.status === "pass"
                        ? "border-emerald-500/30 text-emerald-300"
                        : check.status === "fail"
                          ? "border-red-500/30 text-red-300"
                          : "border-amber-500/30 text-amber-200")
                    }
                  >
                    {statusLabel(check.status)}
                  </span>
                  <span className="text-xs text-slate-500">
                    {check.severity === "blocking" ? "Blocking check" : "Warning"}
                  </span>
                  {check.acknowledgmentRequired && (
                    <span className="text-xs text-amber-200">Acknowledgment required</span>
                  )}
                </div>
                <p className="mt-2 text-sm text-slate-200">{check.message}</p>
              </li>
            ))}
          </ul>

          {warningDetailsMissing && (
            <p role="alert" className="mt-4 text-sm text-red-200">
              A required warning could not be displayed. Re-check readiness before continuing.
            </p>
          )}

          {requiredWarnings.length > 0 && (
            <fieldset className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
              <legend className="px-1 text-sm font-semibold text-amber-100">
                Required warning acknowledgments
              </legend>
              <div className="space-y-3">
                {requiredWarnings.map((check) => (
                  <label key={check.id} className="flex items-start gap-3 text-sm text-slate-200">
                    <input
                      type="checkbox"
                      checked={acknowledged.has(check.id)}
                      onChange={(event) => {
                        setAcknowledged((current) => {
                          const next = new Set(current);
                          if (event.target.checked) next.add(check.id);
                          else next.delete(check.id);
                          return next;
                        });
                      }}
                      disabled={publishing}
                      className="mt-1 h-4 w-4 shrink-0 accent-amber-400"
                    />
                    <span>I understand and accept: {check.message}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      ) : (
        <p className="mt-5 text-sm text-slate-400">
          Readiness could not be loaded. Retry the check before publishing.
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="mt-5 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200"
        >
          {error}
        </div>
      )}

      {initialRelease &&
        (initialRelease.status === "BLOCKED" || initialRelease.status === "CANCELLED") && (
          <p
            role="status"
            className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100"
          >
            This saved attempt is {initialRelease.status.toLowerCase()} and cannot be resumed. Start
            a new analysis to create a new review.
          </p>
        )}

      {initialRelease && analysis.latestCommitSha !== initialRelease.targetCommitSha && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200"
        >
          The default branch has moved since this release was reviewed. The saved target will not be
          changed. Start a new analysis and review the new commit.
        </p>
      )}

      {release && release.status !== "PUBLISHED" && (
        <p className="mt-4 text-sm text-slate-400">
          Saved release attempt: <span className="font-mono">{release.id}</span> · Status:{" "}
          {release.status}. Retrying reuses this saved release intent.
        </p>
      )}

      {draftSaved && release && release.status !== "PUBLISHED" && (
        <p
          role="status"
          className="mt-5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200"
        >
          Draft saved successfully. It is available in Release history and can be resumed after
          refreshing.
        </p>
      )}

      {publishedUrl ? (
        <div
          role="status"
          className="mt-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4"
        >
          <p className="font-semibold text-emerald-200">Release published successfully.</p>
          <a
            href={publishedUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-2 inline-block text-sm text-emerald-100 underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300"
          >
            Open GitHub Release
          </a>
        </div>
      ) : !needsNewReview ? (
        <>
          {needsNewReview && (
            <p className="mt-4 text-sm text-amber-200">
              This review can no longer be published safely. Re-analyze the repository to start a
              new review.
            </p>
          )}
          {!initialRelease && release === null && (
            <div className="mt-5">
              <button
                type="button"
                onClick={() => void handleSaveDraft()}
                disabled={!canSaveDraft}
                className="w-full rounded-lg border border-cyan-400/50 px-5 py-3 text-sm font-bold text-cyan-200 transition hover:bg-cyan-400/10 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
              >
                {savingDraft ? "Saving draft..." : "Save draft"}
              </button>
              <p className="mt-2 text-xs text-slate-500">
                Save this review for later. This does not create a Git tag or publish a GitHub
                release.
              </p>
            </div>
          )}
          <label className="mt-5 flex items-start gap-3 text-sm text-slate-200">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              disabled={!readiness || publishing || savingDraft || needsNewReview}
              className="mt-1 h-4 w-4 shrink-0 accent-cyan-400"
            />
            <span>
              I reviewed this repository, version, commit, changelog, and readiness result. I
              authorize ShipSafe to create the Git tag and publish the GitHub Release.
            </span>
          </label>
          <button
            type="button"
            onClick={() => void handlePublish()}
            disabled={!canPublish}
            className="mt-4 w-full rounded-lg bg-cyan-400 px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
          >
            {publishing
              ? "Publishing safely..."
              : initialRelease
                ? "Retry saved release attempt"
                : release
                  ? "Retry publishing saved release"
                  : "Confirm and publish release"}
          </button>
          <p className="mt-2 text-xs text-slate-500">
            {readiness?.summary.canPublish === false
              ? "Resolve every blocking check before publishing."
              : !allWarningsAcknowledged
                ? "Acknowledge every required warning before continuing."
                : !versionIsConsistent
                  ? "Validate the version and tag before publishing."
                  : changelog.trim().length === 0
                    ? "A changelog is required."
                    : "Saving a draft does not publish or create a GitHub tag. Publishing requires the separate confirmation above."}
          </p>
        </>
      ) : null}
    </section>
  );
}
