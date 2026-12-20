import { useEffect, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import {
  ApiError,
  api,
  type CommitAnalysis,
  type ReleaseDetail,
  type Repository,
  type User,
  type VersionProposal,
} from "../api/client";
import ReleaseHistory, { type ReleaseHistoryView } from "../components/ReleaseHistory";
import GuidedReleaseReview from "../components/GuidedReleaseReview";
import ThemeToggle from "../components/ThemeToggle";

type DashboardView =
  | "home"
  | "contact"
  | "repositories"
  | "release"
  | "history"
  | "manage-history"
  | "drafts"
  | "archived";

const dashboardRoutes: Record<DashboardView, string> = {
  home: "/",
  contact: "/contact",
  repositories: "/repositories",
  release: "/release",
  history: "/history",
  "manage-history": "/manage-history",
  drafts: "/drafts",
  archived: "/archived",
};

function readDashboardView(pathname: string): DashboardView {
  const path = pathname.replace(/\/+$/, "") || "/";
  const entry = Object.entries(dashboardRoutes).find(([, route]) => route === path);
  return (entry?.[0] as DashboardView | undefined) ?? "home";
}

function readCachedCommitAnalysis(storageKey: string, repositoryId: string): CommitAnalysis | null {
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
      !("latestCommitSha" in value) ||
      typeof value.latestCommitSha !== "string" ||
      !("commits" in value) ||
      !Array.isArray(value.commits) ||
      !("summary" in value) ||
      typeof value.summary !== "object" ||
      value.summary === null
    ) {
      window.localStorage.removeItem(storageKey);
      return null;
    }
    return value as CommitAnalysis;
  } catch {
    return null;
  }
}

interface CachedReleaseWorkspace {
  githubRepoId: string;
  latestCommitSha: string;
  versionProposal: VersionProposal | null;
  versionOverride: string;
  versionTag: string | null;
  generatedChangelog: string;
  changelogText: string;
  changelogEdited: boolean;
  firstReleaseBaseline: "0.1.0" | "1.0.0";
}

function readCachedReleaseWorkspace(
  storageKey: string,
  repositoryId: string,
  latestCommitSha: string,
): CachedReleaseWorkspace | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    if (
      typeof value !== "object" ||
      value === null ||
      !("githubRepoId" in value) ||
      value.githubRepoId !== repositoryId ||
      !("latestCommitSha" in value) ||
      value.latestCommitSha !== latestCommitSha ||
      !("versionProposal" in value) ||
      !("versionOverride" in value) ||
      typeof value.versionOverride !== "string" ||
      !("versionTag" in value) ||
      !(value.versionTag === null || typeof value.versionTag === "string") ||
      !("generatedChangelog" in value) ||
      typeof value.generatedChangelog !== "string" ||
      !("changelogText" in value) ||
      typeof value.changelogText !== "string" ||
      !("changelogEdited" in value) ||
      typeof value.changelogEdited !== "boolean" ||
      !("firstReleaseBaseline" in value) ||
      !(["0.1.0", "1.0.0"] as unknown[]).includes(value.firstReleaseBaseline)
    ) {
      window.localStorage.removeItem(storageKey);
      return null;
    }
    return value as CachedReleaseWorkspace;
  } catch {
    return null;
  }
}

interface DashboardPageProps {
  user: User;
  onLogout: () => Promise<void>;
  initialPathname?: string;
  initialRepositories?: Repository[];
}

export default function DashboardPage({
  user,
  onLogout,
  initialPathname = typeof window === "undefined" ? "/" : window.location.pathname,
  initialRepositories,
}: DashboardPageProps) {
  const [repositories, setRepositories] = useState<Repository[]>(
    (initialRepositories ?? []).map((repository) => ({ ...repository, selected: false })),
  );
  const activeRepositoryStorageKey = `shipsafe.activeRepositoryId:${user.id}`;
  const [currentPage, setCurrentPage] = useState<DashboardView>(() =>
    readDashboardView(initialPathname),
  );
  const [navigationProgress, setNavigationProgress] = useState(false);

  useEffect(() => {
    const startProgress = () => setNavigationProgress(true);
    window.addEventListener("shipsafe:navigation-start", startProgress);
    return () => window.removeEventListener("shipsafe:navigation-start", startProgress);
  }, []);

  useEffect(() => {
    if (!navigationProgress) return;
    const timeout = window.setTimeout(() => setNavigationProgress(false), 600);
    return () => window.clearTimeout(timeout);
  }, [currentPage, navigationProgress]);

  useEffect(() => {
    const titles: Record<DashboardView, string> = {
      home: "Dashboard",
      contact: "Contact",
      repositories: "Repositories",
      release: "Release workspace",
      history: "Published history",
      "manage-history": "Manage history",
      drafts: "Release drafts",
      archived: "Archived releases",
    };
    const descriptions: Record<DashboardView, string> = {
      home: "Manage GitHub repositories and prepare safer software releases with ShipSafe.",
      contact: "Get help, report an issue, or suggest an improvement for ShipSafe.",
      repositories: "Search and select GitHub repositories for safe release preparation.",
      release: "Analyze commits, review release readiness, and publish with human confirmation.",
      history: "Browse published GitHub releases tracked by ShipSafe.",
      "manage-history": "Manage saved ShipSafe release records.",
      drafts: "Resume saved release drafts in ShipSafe.",
      archived: "Browse and restore archived ShipSafe release records.",
    };
    document.title = `${titles[currentPage]} | ShipSafe`;
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (description) description.content = descriptions[currentPage];
  }, [currentPage]);
  function navigateTo(nextPage: DashboardView, replace = false) {
    if (nextPage === currentPage) return;
    setNavigationProgress(true);
    if (replace) {
      window.history.replaceState(null, "", dashboardRoutes[nextPage]);
    } else {
      window.history.pushState(null, "", dashboardRoutes[nextPage]);
    }
    window.dispatchEvent(new Event("shipsafe:navigation-start"));
    setCurrentPage(nextPage);
  }
  function handleDashboardNavigation(
    event: ReactMouseEvent<HTMLAnchorElement>,
    nextPage: DashboardView,
  ) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    navigateTo(nextPage);
  }

  useEffect(() => {
    const handlePopState = () => {
      window.dispatchEvent(new Event("shipsafe:navigation-start"));
      setCurrentPage(readDashboardView(window.location.pathname));
    };
    const handleInternalLink = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest<HTMLAnchorElement>("a[href]");
      if (
        !anchor ||
        anchor.target === "_blank" ||
        anchor.hasAttribute("download") ||
        anchor.origin !== window.location.origin
      ) {
        return;
      }
      const destination = new URL(anchor.href);
      if (destination.hash && destination.pathname === window.location.pathname) {
        return;
      }
      const nextPage = Object.entries(dashboardRoutes).find(
        ([, route]) =>
          route === destination.pathname.replace(/\/+$/, "") || route === destination.pathname,
      )?.[0] as DashboardView | undefined;
      if (!nextPage) return;
      event.preventDefault();
      if (
        destination.pathname.replace(/\/+$/, "") !== window.location.pathname.replace(/\/+$/, "")
      ) {
        navigateTo(nextPage);
      }
      const menu = anchor.closest("details");
      menu?.removeAttribute("open");
    };

    window.addEventListener("popstate", handlePopState);
    document.addEventListener("click", handleInternalLink);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      document.removeEventListener("click", handleInternalLink);
    };
  }, [currentPage]);
  useEffect(() => {
    const menus = document.querySelectorAll<HTMLDetailsElement>(
      "[data-more-menu], [data-mobile-menu], [data-profile-menu]",
    );
    const closeOpenMenus = (event: PointerEvent) => {
      menus.forEach((menu) => {
        if (menu.open && event.target instanceof Node && !menu.contains(event.target)) {
          menu.open = false;
        }
      });
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      menus.forEach((menu) => {
        if (menu.open) {
          menu.open = false;
          menu.querySelector("summary")?.focus();
        }
      });
    };
    document.addEventListener("pointerdown", closeOpenMenus);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOpenMenus);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  const [activeRepositoryId, setActiveRepositoryId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(activeRepositoryStorageKey);
  });
  const [publishedRelease, setPublishedRelease] = useState<{
    fullName: string;
    tag: string;
    url: string;
  } | null>(null);
  const repositorySearchStorageKey = `shipsafe.repositorySearch:${user.id}`;
  const [query, setQuery] = useState(() => {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem(repositorySearchStorageKey) ?? "";
  });

  useEffect(() => {
    window.localStorage.setItem(repositorySearchStorageKey, query);
  }, [repositorySearchStorageKey, query]);
  const [loading, setLoading] = useState(initialRepositories === undefined);
  const [error, setError] = useState<string | null>(null);
  const [repositoryRetryKey, setRepositoryRetryKey] = useState(0);
  const [githubReconnectRequired, setGithubReconnectRequired] = useState(false);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [analysis, setAnalysis] = useState<CommitAnalysis | null>(null);
  const [workspaceHydratedFor, setWorkspaceHydratedFor] = useState<string | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [generatedChangelog, setGeneratedChangelog] = useState("");
  const [changelogText, setChangelogText] = useState("");
  const [changelogEdited, setChangelogEdited] = useState(false);
  const [changelogLoading, setChangelogLoading] = useState(false);
  const [changelogError, setChangelogError] = useState<string | null>(null);
  const [firstReleaseBaseline, setFirstReleaseBaseline] = useState<"0.1.0" | "1.0.0">("0.1.0");
  const [versionProposal, setVersionProposal] = useState<
    import("../api/client").VersionProposal | null
  >(null);
  const [versionOverride, setVersionOverride] = useState("");
  const [versionError, setVersionError] = useState<string | null>(null);
  const [versionTag, setVersionTag] = useState<string | null>(null);
  const [versionLoading, setVersionLoading] = useState(false);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [analysisRevision, setAnalysisRevision] = useState(0);
  const [releasePublishing, setReleasePublishing] = useState(false);
  const [resumedRelease, setResumedRelease] = useState<ReleaseDetail | null>(null);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      setGithubReconnectRequired(false);

      api
        .getRepositories(query)
        .then((result) => {
          if (active) {
            // Restore the active repository across ordinary page reloads.
            // A successful publish explicitly clears this saved selection.
            setRepositories(
              result.repositories.map((repository) => ({
                ...repository,
                selected: repository.githubRepoId === activeRepositoryId,
              })),
            );
          }
        })
        .catch((cause: unknown) => {
          if (active) {
            if (
              cause instanceof ApiError &&
              (cause.code === "token_revoked" || cause.code === "sign_in_required")
            ) {
              setGithubReconnectRequired(true);
              setError(
                "Your ShipSafe session is active, but GitHub authorization needs to be renewed.",
              );
            } else {
              setError(
                cause instanceof Error ? cause.message : "Could not load your repositories.",
              );
            }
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
  }, [query, repositoryRetryKey, activeRepositoryId]);

  async function handleSelect(repository: Repository) {
    setSelectingId(repository.githubRepoId);
    setError(null);

    try {
      const selected = await api.selectRepository(repository.githubRepoId);
      const previouslySelectedId = activeRepositoryId;
      setResumedRelease(null);
      setPublishedRelease(null);
      setActiveRepositoryId(selected.githubRepoId);
      window.localStorage.setItem(activeRepositoryStorageKey, selected.githubRepoId);
      setWorkspaceHydratedFor(null);

      if (previouslySelectedId !== selected.githubRepoId) {
        setAnalysis(null);
        setAnalysisError(null);
        setVersionProposal(null);
        setVersionOverride("");
        setVersionTag(null);
        setVersionError(null);
        setGeneratedChangelog("");
        setChangelogText("");
        setChangelogEdited(false);
        setChangelogError(null);
      }
      setRepositories((current) =>
        current.map((item) => ({
          ...item,
          selected: item.githubRepoId === selected.githubRepoId,
        })),
      );
      navigateTo("release");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not select this repository.");
    } finally {
      setSelectingId(null);
    }
  }

  function handleUnselectRepository() {
    const repositoryId = activeRepositoryId;
    setActiveRepositoryId(null);
    window.localStorage.removeItem(activeRepositoryStorageKey);
    if (repositoryId) {
      window.localStorage.removeItem(`shipsafe.commitAnalysis:${user.id}:${repositoryId}`);
      window.localStorage.removeItem(`shipsafe.releaseWorkspace:${user.id}:${repositoryId}`);
    }
    setRepositories((current) => current.map((item) => ({ ...item, selected: false })));
    setResumedRelease(null);
    setPublishedRelease(null);
    setAnalysis(null);
    setAnalysisError(null);
    setVersionProposal(null);
    setVersionOverride("");
    setVersionTag(null);
    setVersionError(null);
    setGeneratedChangelog("");
    setChangelogText("");
    setChangelogEdited(false);
    setChangelogError(null);
    setWorkspaceHydratedFor(null);
    navigateTo("repositories");
  }

  async function handleAnalyze() {
    if (!selectedRepository) return;
    setResumedRelease(null);
    setAnalysisLoading(true);
    setAnalysisError(null);
    // A failed re-analysis must not leave an older target available for publishing.
    setAnalysis(null);
    setVersionProposal(null);
    setVersionTag(null);
    setVersionError(null);
    try {
      const result = await api.getCommitAnalysis(selectedRepository.githubRepoId);
      window.localStorage.setItem(
        `shipsafe.commitAnalysis:${user.id}:${selectedRepository.githubRepoId}`,
        JSON.stringify(result),
      );
      setAnalysis(result);
      setAnalysisRevision((value) => value + 1);
      setVersionLoading(true);
      const proposal = await api.proposeVersion({
        latestVersion: result.latestReleaseTag?.replace(/^v/, "") ?? null,
        commits: result.commits.map(({ type, isBreaking }) => ({ type, isBreaking })),
        ...(result.latestReleaseTag === null ? { firstReleaseBaseline } : {}),
      });
      setVersionProposal(proposal);
      setVersionOverride(proposal.version);
      setVersionTag(proposal.tag);
      setVersionError(null);
      setChangelogLoading(true);
      try {
        const draft = await api.generateChangelog(result.commits);
        setGeneratedChangelog(draft.markdown);
        setChangelogText((current) => (changelogEdited ? current : draft.markdown));
        setChangelogError(null);
      } catch (cause) {
        setChangelogError(cause instanceof Error ? cause.message : "Could not generate changelog.");
      }
    } catch (cause) {
      setAnalysisError(
        cause instanceof Error ? cause.message : "Could not analyze commit history.",
      );
    } finally {
      setChangelogLoading(false);
      setVersionLoading(false);
      setAnalysisLoading(false);
    }
  }

  async function handleResumeReview(input: { release: ReleaseDetail; analysis: CommitAnalysis }) {
    const { release, analysis: currentAnalysis } = input;
    const selected = await api.selectRepository(release.githubRepoId);
    setActiveRepositoryId(selected.githubRepoId);
    window.localStorage.setItem(activeRepositoryStorageKey, selected.githubRepoId);
    setPublishedRelease(null);
    setRepositories((current) => {
      const alreadyListed = current.some((item) => item.githubRepoId === selected.githubRepoId);
      const updated = current.map((item) => ({
        ...item,
        selected: item.githubRepoId === selected.githubRepoId,
      }));
      return alreadyListed
        ? updated
        : [...updated, { ...currentAnalysis.repository, selected: true }];
    });
    setAnalysis(currentAnalysis);
    setAnalysisError(null);
    setAnalysisRevision((value) => value + 1);
    setVersionProposal({
      version: release.version,
      tag: release.tag,
      bump: currentAnalysis.latestReleaseTag === null ? "first_release" : "patch",
      reason: "Restored from your saved release draft.",
    });
    setVersionOverride(release.version);
    setVersionTag(release.tag);
    setVersionError(null);
    setGeneratedChangelog(release.changelog);
    setChangelogText(release.changelog);
    setChangelogEdited(true);
    setChangelogError(null);
    setResumedRelease(release);
    navigateTo("release");
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const releaseId = params.get("resumeReleaseId");
    if (!releaseId) return;
    params.delete("resumeReleaseId");
    const nextSearch = params.toString();
    window.history.replaceState(
      null,
      "",
      window.location.pathname + (nextSearch ? `?${nextSearch}` : ""),
    );
    void (async () => {
      try {
        const release = await api.getRelease(releaseId);
        const currentAnalysis = await api.getCommitAnalysis(release.githubRepoId);
        await handleResumeReview({ release, analysis: currentAnalysis });
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not resume this saved release.");
        navigateTo("release");
      }
    })();
  }, []);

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

  const selectedRepository = repositories.find(
    (repository) => repository.githubRepoId === activeRepositoryId,
  );
  useEffect(() => {
    if (!selectedRepository) {
      setAnalysis(null);
      setWorkspaceHydratedFor(null);
      return;
    }
    const repositoryId = selectedRepository.githubRepoId;
    const analysisKey = `shipsafe.commitAnalysis:${user.id}:${repositoryId}`;
    const workspaceKey = `shipsafe.releaseWorkspace:${user.id}:${repositoryId}`;
    const cachedAnalysis = readCachedCommitAnalysis(analysisKey, repositoryId);
    setAnalysis(cachedAnalysis);
    setAnalysisError(null);
    if (cachedAnalysis) {
      const workspace = readCachedReleaseWorkspace(
        workspaceKey,
        repositoryId,
        cachedAnalysis.latestCommitSha,
      );
      setVersionProposal(workspace?.versionProposal ?? null);
      setVersionOverride(workspace?.versionOverride ?? "");
      setVersionTag(workspace?.versionTag ?? null);
      setGeneratedChangelog(workspace?.generatedChangelog ?? "");
      setChangelogText(workspace?.changelogText ?? "");
      setChangelogEdited(workspace?.changelogEdited ?? false);
      setFirstReleaseBaseline(workspace?.firstReleaseBaseline ?? "0.1.0");
    } else {
      setVersionProposal(null);
      setVersionOverride("");
      setVersionTag(null);
      setGeneratedChangelog("");
      setChangelogText("");
      setChangelogEdited(false);
    }
    setWorkspaceHydratedFor(repositoryId);
  }, [selectedRepository?.githubRepoId, user.id]);

  useEffect(() => {
    if (
      !selectedRepository ||
      !analysis ||
      workspaceHydratedFor !== selectedRepository.githubRepoId
    )
      return;
    const workspace: CachedReleaseWorkspace = {
      githubRepoId: selectedRepository.githubRepoId,
      latestCommitSha: analysis.latestCommitSha,
      versionProposal,
      versionOverride,
      versionTag,
      generatedChangelog,
      changelogText,
      changelogEdited,
      firstReleaseBaseline,
    };
    try {
      window.localStorage.setItem(
        `shipsafe.releaseWorkspace:${user.id}:${selectedRepository.githubRepoId}`,
        JSON.stringify(workspace),
      );
    } catch {
      // Workspace restoration is best-effort when browser storage is unavailable.
    }
  }, [
    selectedRepository?.githubRepoId,
    analysis,
    versionProposal,
    versionOverride,
    versionTag,
    generatedChangelog,
    changelogText,
    changelogEdited,
    firstReleaseBaseline,
    workspaceHydratedFor,
    user.id,
  ]);

  const resumedReleaseId = resumedRelease?.id;

  useEffect(() => {
    if (resumedReleaseId !== undefined) {
      document
        .getElementById("guided-release-review")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [resumedReleaseId]);

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      {navigationProgress && (
        <div
          className="dashboard-navigation-progress"
          role="progressbar"
          aria-label="Loading page"
        />
      )}
      <header className="border-b border-slate-800 bg-slate-900/70">
        <div className="mx-auto flex min-w-0 max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:gap-4 sm:px-6 sm:py-4">
          <a
            href="/"
            aria-label="ShipSafe home"
            className="shrink-0 text-base font-semibold tracking-tight text-slate-100"
          >
            ShipSafe
          </a>
          <nav
            aria-label="Main navigation"
            className="hidden min-w-0 flex-1 flex-wrap items-center justify-center gap-1 rounded-xl border border-slate-800 bg-slate-950/70 p-1 sm:flex"
          >
            {(
              [
                ["home", "Home"],
                ["repositories", "Repositories"],
                ["contact", "Contact"],
              ] as const
            ).map(([page, label]) => (
              <a
                key={page}
                href={dashboardRoutes[page]}
                onClick={(event) => handleDashboardNavigation(event, page)}
                aria-current={currentPage === page ? "page" : undefined}
                className={
                  "rounded-lg px-3 py-2 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400 " +
                  (currentPage === page
                    ? "bg-cyan-400/10 text-cyan-300"
                    : "text-slate-400 hover:bg-slate-800 hover:text-slate-100")
                }
              >
                {label}
              </a>
            ))}
            <details className="group relative" data-more-menu>
              <summary className="cursor-pointer list-none rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400 [&::-webkit-details-marker]:hidden">
                More <span aria-hidden="true">▾</span>
              </summary>
              <div className="absolute right-0 z-20 mt-2 min-w-52 rounded-xl border border-slate-700 bg-slate-900 p-2 shadow-xl">
                {(
                  [
                    ["release", "Release workspace"],
                    ["history", "Published history"],
                    ["manage-history", "Manage history"],
                    ["drafts", "Drafts"],
                    ["archived", "Archived"],
                  ] as const
                ).map(([page, label]) => (
                  <a
                    key={page}
                    href={dashboardRoutes[page]}
                    onClick={(event) => {
                      handleDashboardNavigation(event, page);
                      event.currentTarget.closest("details")?.removeAttribute("open");
                    }}
                    aria-current={currentPage === page ? "page" : undefined}
                    className={
                      "block w-full rounded-lg px-3 py-2 text-left text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400 " +
                      (currentPage === page
                        ? "bg-cyan-400/10 text-cyan-300"
                        : "text-slate-300 hover:bg-slate-800 hover:text-slate-100")
                    }
                  >
                    {label}
                  </a>
                ))}
              </div>
            </details>
          </nav>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <ThemeToggle />
            <details className="relative sm:hidden" data-mobile-menu>
              <summary
                aria-label="Open navigation menu"
                className="flex h-10 w-10 cursor-pointer list-none flex-col items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950/70 text-slate-200 hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400 [&::-webkit-details-marker]:hidden"
              >
                <span className="h-0.5 w-5 rounded-full bg-current" />
                <span className="h-0.5 w-5 rounded-full bg-current" />
                <span className="h-0.5 w-5 rounded-full bg-current" />
              </summary>
              <nav
                aria-label="Mobile navigation"
                className="fixed right-4 top-16 z-50 flex max-h-[calc(100dvh-5rem)] w-[min(20rem,calc(100vw-2rem))] flex-col overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-2 shadow-xl sm:absolute sm:right-0 sm:top-auto sm:mt-3 sm:max-h-[calc(100vh-6rem)]"
              >
                {(
                  [
                    ["home", "Home"],
                    ["repositories", "Repositories"],
                    ["contact", "Contact"],
                  ] as const
                ).map(([page, label]) => (
                  <a
                    key={page}
                    href={dashboardRoutes[page]}
                    onClick={(event) => {
                      handleDashboardNavigation(event, page);
                      event.currentTarget.closest("details")?.removeAttribute("open");
                    }}
                    aria-current={currentPage === page ? "page" : undefined}
                    className={
                      "block rounded-lg px-3 py-2.5 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400 " +
                      (currentPage === page
                        ? "bg-cyan-400/10 text-cyan-300"
                        : "text-slate-300 hover:bg-slate-800 hover:text-slate-100")
                    }
                  >
                    {label}
                  </a>
                ))}
                <details className="group">
                  <summary className="cursor-pointer list-none rounded-lg px-3 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400 [&::-webkit-details-marker]:hidden">
                    More <span aria-hidden="true">▾</span>
                  </summary>
                  <div className="mt-1 flex flex-col border-l border-slate-700 pl-2">
                    {(
                      [
                        ["release", "Release workspace"],
                        ["history", "Published history"],
                        ["manage-history", "Manage history"],
                        ["drafts", "Drafts"],
                        ["archived", "Archived"],
                      ] as const
                    ).map(([page, label]) => (
                      <a
                        key={page}
                        href={dashboardRoutes[page]}
                        onClick={(event) => {
                          handleDashboardNavigation(event, page);
                          event.currentTarget
                            .closest("[data-mobile-menu]")
                            ?.removeAttribute("open");
                        }}
                        aria-current={currentPage === page ? "page" : undefined}
                        className={
                          "block rounded-lg px-3 py-2.5 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400 " +
                          (currentPage === page
                            ? "bg-cyan-400/10 text-cyan-300"
                            : "text-slate-300 hover:bg-slate-800 hover:text-slate-100")
                        }
                      >
                        {label}
                      </a>
                    ))}
                  </div>
                </details>
              </nav>
            </details>
            <details className="relative" data-profile-menu>
              <summary
                aria-label="Open account menu"
                title="Account menu"
                className="flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-full border border-slate-700 bg-slate-800 text-sm font-semibold text-slate-100 transition hover:border-cyan-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400 [&::-webkit-details-marker]:hidden"
              >
                <span aria-hidden="true">{user.username.slice(0, 1).toUpperCase()}</span>
                <img
                  src={user.avatarUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={(event) => {
                    event.currentTarget.style.display = "none";
                  }}
                  className="absolute h-10 w-10 rounded-full border border-slate-700 bg-slate-800 object-cover"
                />
              </summary>
              <div className="fixed right-4 top-16 z-50 max-h-[calc(100dvh-5rem)] w-[min(16rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-2 shadow-xl sm:absolute sm:right-0 sm:top-auto sm:mt-3 sm:max-h-[calc(100vh-6rem)] sm:w-64">
                <div className="border-b border-slate-800 px-3 py-3">
                  <p className="truncate text-sm font-semibold text-slate-100">{user.username}</p>
                  <p className="mt-1 text-xs text-slate-400">ShipSafe account</p>
                </div>
                <a
                  href={`https://github.com/${encodeURIComponent(user.username)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 block rounded-lg px-3 py-2 text-sm text-slate-300 transition hover:bg-slate-800 hover:text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400"
                >
                  View GitHub profile
                </a>
                <a
                  href={dashboardRoutes.repositories}
                  className="block rounded-lg px-3 py-2 text-sm text-slate-300 transition hover:bg-slate-800 hover:text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400"
                >
                  My repositories
                </a>
                <div className="my-2 border-t border-slate-800" />
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  disabled={loggingOut || releasePublishing}
                  className="block w-full rounded-lg px-3 py-2 text-left text-sm text-rose-300 transition hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loggingOut ? "Signing out..." : "Sign out"}
                </button>
              </div>
            </details>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="mb-10">
          <p className="text-sm font-medium uppercase tracking-wider text-cyan-400">
            YOUR WORKSPACE
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">
            {currentPage === "home"
              ? "Dashboard"
              : currentPage === "contact"
                ? "Contact ShipSafe"
                : currentPage === "repositories"
                  ? "Your repositories"
                  : currentPage === "release"
                    ? "Release workspace"
                    : currentPage === "history"
                      ? "Published history"
                      : currentPage === "manage-history"
                        ? "Manage history"
                        : currentPage === "drafts"
                          ? "Drafts"
                          : "Archived"}
          </h1>
          <p className="mt-3 max-w-2xl text-slate-400">
            {currentPage === "repositories"
              ? "Choose a GitHub repository to work with. ShipSafe keeps you in control of every release."
              : currentPage === "home"
                ? "Your release workspace at a glance. Choose where you want to continue."
                : currentPage === "contact"
                  ? "Get help with ShipSafe, report a problem, or suggest an improvement."
                  : currentPage === "release"
                    ? "Analyze commits, prepare your version and changelog, then review every safeguard before publishing."
                    : currentPage === "history"
                      ? "Browse published releases across your connected repositories."
                      : currentPage === "manage-history"
                        ? "Manage saved release records and safely remove eligible history."
                        : currentPage === "drafts"
                          ? "Review and resume saved release drafts."
                          : "Browse archived published releases and restore them when needed."}
          </p>
        </div>

        {publishedRelease && (
          <section
            role="status"
            className="mb-8 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-5"
          >
            <p className="font-semibold text-emerald-300">Release published successfully</p>
            <p className="mt-1 text-sm text-slate-300">
              {publishedRelease.fullName} · {publishedRelease.tag}
            </p>
            <a
              href={publishedRelease.url}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-block text-sm text-cyan-300 underline underline-offset-4"
            >
              View GitHub release
            </a>
            <p className="mt-2 text-sm text-slate-400">
              Choose a repository whenever you are ready for your next task.
            </p>
          </section>
        )}

        {currentPage === "home" && (
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                title: "Repositories",
                description: "Browse and select a GitHub repository.",
                page: "repositories" as const,
              },
              {
                title: "Release workspace",
                description: "Prepare and review a release safely.",
                page: "release" as const,
              },
              {
                title: "Published history",
                description: "View your published releases.",
                page: "history" as const,
              },
              {
                title: "Manage history",
                description: "Manage saved release records.",
                page: "manage-history" as const,
              },
              {
                title: "Drafts",
                description: "Continue a saved release draft.",
                page: "drafts" as const,
              },
              {
                title: "Archived",
                description: "View and restore archived releases.",
                page: "archived" as const,
              },
            ].map((item) => (
              <a
                key={item.page}
                href={dashboardRoutes[item.page]}
                className="block rounded-2xl border border-slate-800 bg-slate-900/60 p-4 text-left transition hover:border-cyan-400/40 hover:bg-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400 sm:p-5"
              >
                <h2 className="font-semibold text-slate-100">{item.title}</h2>
                <p className="mt-2 text-sm text-slate-400">{item.description}</p>
              </a>
            ))}
          </section>
        )}

        {currentPage === "contact" && (
          <div className="grid max-w-4xl gap-5 lg:grid-cols-[1.2fr_0.8fr]">
            <section className="rounded-2xl border border-cyan-400/30 bg-gradient-to-br from-cyan-400/10 via-slate-900/80 to-slate-900/80 p-7 shadow-xl shadow-cyan-950/10">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-cyan-300/25 bg-cyan-300/10 text-cyan-200">
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  className="h-6 w-6 fill-none stroke-current"
                  strokeWidth="1.7"
                >
                  <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5v-13Z" />
                  <path d="M8 8h8M8 12h8M8 16h5" />
                </svg>
              </div>
              <p className="mt-5 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
                Start here
              </p>
              <h2 className="mt-2 text-2xl font-bold text-slate-100">ShipSafe User Guide</h2>
              <p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">
                New to ShipSafe? Follow the step-by-step guide to connect GitHub, choose a
                repository, analyze commits, review readiness, prepare a changelog, and publish
                safely. It also explains common errors and how to resolve them.
              </p>
              <a
                href="https://github.com/yuvaanpandey10/ShipSafe/blob/main/docs/user-guide.md"
                target="_blank"
                rel="noreferrer"
                className="mt-6 inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300"
              >
                Read the complete user guide
                <span aria-hidden="true">↗</span>
              </a>
              <p className="mt-3 text-xs text-slate-500">
                Includes first-time setup, the full release workflow, troubleshooting, and a
                pre-publish checklist.
              </p>
            </section>
            <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-7">
              <h2 className="text-lg font-semibold">Need more help?</h2>
              <p className="mt-2 text-sm leading-6 text-slate-400">
                Report a bug, ask a question, or suggest an improvement through the ShipSafe GitHub
                project. Include the page, action, and exact error message when possible. Never
                share passwords, access tokens, or session cookies.
              </p>
              <a
                href="https://github.com/yuvaanpandey10/ShipSafe/issues"
                target="_blank"
                rel="noreferrer"
                className="mt-5 inline-flex rounded-lg border border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-cyan-400/50 hover:text-cyan-200"
              >
                Contact support on GitHub
              </a>
            </section>
          </div>
        )}

        {currentPage === "release" && selectedRepository && (
          <section className="mb-8 rounded-xl border border-cyan-400/20 bg-cyan-400/5 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                  Selected repository
                </p>
                <p className="mt-2 font-semibold">{selectedRepository.fullName}</p>
                <p className="mt-1 text-sm text-slate-400">
                  Default branch: {selectedRepository.defaultBranch}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled
                  className="rounded-lg border border-cyan-400/20 bg-cyan-400/10 px-3 py-2 text-sm font-medium text-cyan-300 disabled:cursor-default disabled:opacity-100"
                >
                  Currently selected
                </button>
                <button
                  type="button"
                  onClick={handleUnselectRepository}
                  disabled={analysisLoading || releasePublishing}
                  className="rounded-lg border border-slate-600 px-3 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                >
                  Unselect repository
                </button>
              </div>
            </div>
          </section>
        )}

        {currentPage === "release" && selectedRepository && (
          <section className="mb-8 rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold">Commit history</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Conventional Commit compliance and breaking changes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleAnalyze()}
                disabled={analysisLoading || releasePublishing}
                aria-busy={analysisLoading}
                className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {analysisLoading && (
                  <span className="loading-spinner h-4 w-4 text-slate-950" aria-hidden="true" />
                )}
                {analysisLoading
                  ? versionLoading
                    ? "Preparing version..."
                    : changelogLoading
                      ? "Generating changelog..."
                      : "Analyzing commits..."
                  : analysis
                    ? "Re-analyze commits"
                    : "Analyze commits"}
              </button>
            </div>
            {analysisError && (
              <p role="alert" className="mt-4 text-sm text-red-300">
                {analysisError}
              </p>
            )}
            {analysis && (
              <>
                <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg bg-slate-950 p-3">
                    <p className="text-xs text-slate-500">Commits</p>
                    <p className="mt-1 text-xl font-semibold">{analysis.summary.total}</p>
                  </div>
                  <div className="rounded-lg bg-slate-950 p-3">
                    <p className="text-xs text-slate-500">Conventional</p>
                    <p className="mt-1 text-xl font-semibold">
                      {analysis.summary.compliancePercent}%
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-950 p-3">
                    <p className="text-xs text-slate-500">Warnings</p>
                    <p className="mt-1 text-xl font-semibold">{analysis.summary.nonConventional}</p>
                  </div>
                  <div className="rounded-lg bg-slate-950 p-3">
                    <p className="text-xs text-slate-500">Breaking</p>
                    <p className="mt-1 text-xl font-semibold text-amber-300">
                      {analysis.summary.breaking}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-xs text-slate-500">
                  {analysis.latestReleaseTag
                    ? "History since " + analysis.latestReleaseTag
                    : "No release tag found; showing available recent history."}
                  {analysis.truncated
                    ? " History truncated: " +
                      analysis.commits.length +
                      " of at least " +
                      analysis.totalAvailable +
                      " commits shown."
                    : ""}
                </p>
                <div className="mt-4 max-h-[32rem] space-y-2 overflow-auto">
                  {analysis.commits.map((commit) => (
                    <article
                      key={commit.sha}
                      className={
                        "rounded-lg border p-3 " +
                        (commit.isBreaking
                          ? "border-amber-400/50 bg-amber-400/5"
                          : "border-slate-800 bg-slate-950/60")
                      }
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={
                            commit.compliance === "conventional"
                              ? "text-emerald-300"
                              : "text-amber-300"
                          }
                        >
                          {commit.parseStatus}
                        </span>
                        {commit.isBreaking && (
                          <span className="font-semibold text-amber-300">BREAKING</span>
                        )}
                        {commit.type && (
                          <span className="text-slate-500">
                            {commit.type}
                            {commit.scope ? "(" + commit.scope + ")" : ""}
                          </span>
                        )}
                      </div>
                      <a
                        href={commit.url}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 block break-words text-sm text-slate-200 hover:text-cyan-300"
                      >
                        {commit.header || commit.message}
                      </a>
                      {commit.breakingChangeDescriptions.map((description, index) => (
                        <p key={index} className="mt-2 text-xs text-amber-200">
                          {description}
                        </p>
                      ))}
                      {commit.compliance !== "conventional" && (
                        <p className="mt-1 text-xs text-amber-300">
                          Non-conventional commit — warning only.
                        </p>
                      )}
                    </article>
                  ))}
                </div>
              </>
            )}
          </section>
        )}

        {currentPage === "release" && analysis && (
          <section className="mb-8 rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
            <h2 className="text-lg font-semibold">Version proposal</h2>
            {versionLoading ? (
              <p className="mt-3 text-sm text-slate-400">Calculating version...</p>
            ) : versionProposal ? (
              <>
                {analysis.latestReleaseTag === null && (
                  <label className="mt-4 block max-w-xs text-sm text-slate-300">
                    First release baseline
                    <select
                      value={firstReleaseBaseline}
                      onChange={(event) =>
                        setFirstReleaseBaseline(event.target.value as "0.1.0" | "1.0.0")
                      }
                      className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2"
                    >
                      <option value="0.1.0">0.1.0 — initial development</option>
                      <option value="1.0.0">1.0.0 — stable first release</option>
                    </select>
                  </label>
                )}
                <div className="mt-4 rounded-lg bg-slate-950 p-4">
                  <p className="text-xs uppercase tracking-wide text-slate-500">
                    Suggested version
                  </p>
                  <p className="mt-1 text-2xl font-bold text-cyan-300">{versionProposal.version}</p>
                  <p className="mt-2 text-sm text-slate-400">{versionProposal.reason}</p>
                </div>
                <div className="mt-4 flex flex-wrap items-end gap-3">
                  <label className="min-w-0 flex-1 text-sm text-slate-300">
                    Override version
                    <input
                      value={versionOverride}
                      onChange={(event) => {
                        setVersionOverride(event.target.value);
                        setVersionTag(null);
                      }}
                      placeholder="1.2.3"
                      className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={async () => {
                      setVersionLoading(true);
                      setVersionError(null);
                      try {
                        if (analysis.latestReleaseTag === null) {
                          const proposal = await api.proposeVersion({
                            latestVersion: null,
                            commits: analysis.commits.map(({ type, isBreaking }) => ({
                              type,
                              isBreaking,
                            })),
                            firstReleaseBaseline,
                          });
                          setVersionProposal(proposal);
                          setVersionOverride(proposal.version);
                          setVersionTag(proposal.tag);
                        } else {
                          const result = await api.validateVersionOverride(
                            versionOverride,
                            analysis.latestReleaseTag.replace(/^v/, ""),
                          );
                          if (!result.valid) {
                            setVersionError(result.error ?? "Invalid version.");
                            setVersionTag(null);
                          } else {
                            setVersionTag(result.tag);
                            setVersionError(null);
                          }
                        }
                      } catch (cause) {
                        setVersionError(
                          cause instanceof Error ? cause.message : "Could not validate version.",
                        );
                      } finally {
                        setVersionLoading(false);
                      }
                    }}
                    disabled={versionLoading || releasePublishing}
                    className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50"
                  >
                    {analysis.latestReleaseTag === null ? "Apply baseline" : "Validate override"}
                  </button>
                </div>
                {versionError && (
                  <p role="alert" className="mt-3 text-sm text-red-300">
                    {versionError}
                  </p>
                )}
                {versionTag && (
                  <p className="mt-3 text-sm text-emerald-300">Release tag: {versionTag}</p>
                )}
              </>
            ) : (
              <p className="mt-3 text-sm text-slate-400">Analyze commits to propose a version.</p>
            )}
          </section>
        )}

        {currentPage === "release" && analysis && (
          <section className="mb-8 rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">Changelog draft</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Edit the generated Markdown before using it in a release.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setChangelogText(generatedChangelog);
                  setChangelogEdited(false);
                  setChangelogError(null);
                }}
                disabled={changelogLoading || !generatedChangelog || releasePublishing}
                className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300 disabled:opacity-50"
              >
                Regenerate / discard edits
              </button>
            </div>
            {changelogLoading && <p className="mt-3 text-sm text-slate-400">Generating draft...</p>}
            {changelogError && (
              <p role="alert" className="mt-3 text-sm text-red-300">
                {changelogError}
              </p>
            )}
            <textarea
              aria-label="Editable changelog Markdown"
              value={changelogText}
              onChange={(event) => {
                setChangelogText(event.target.value);
                setChangelogEdited(true);
              }}
              rows={14}
              disabled={releasePublishing}
              className="mt-4 w-full rounded-lg border border-slate-700 bg-slate-950 p-4 font-mono text-sm text-slate-200 outline-none focus:border-cyan-500"
            />
            <p className="mt-2 text-xs text-slate-500">
              {changelogEdited
                ? "Your edits are preserved when commit analysis runs again."
                : "Generated draft — edit this text to customize the changelog."}
            </p>
          </section>
        )}

        {currentPage === "release" &&
          selectedRepository &&
          analysis &&
          versionProposal &&
          versionTag && (
            <section id="guided-release-review" className="scroll-mt-6">
              <GuidedReleaseReview
                key={`${selectedRepository.githubRepoId}:${analysis.latestCommitSha}:${versionTag}:${analysisRevision}`}
                repository={selectedRepository}
                analysis={analysis}
                version={versionOverride}
                tag={versionTag}
                changelog={changelogText}
                initialRelease={
                  resumedRelease?.githubRepoId === selectedRepository.githubRepoId
                    ? resumedRelease
                    : undefined
                }
                onPublished={(release) => {
                  setResumedRelease(null);
                  setHistoryRefreshKey((value) => value + 1);
                  setPublishedRelease({
                    fullName: selectedRepository.fullName,
                    tag: release.tag,
                    url: `https://github.com/${selectedRepository.fullName}/releases/tag/${encodeURIComponent(release.tag)}`,
                  });
                  setActiveRepositoryId(null);
                  window.localStorage.removeItem(activeRepositoryStorageKey);
                  window.localStorage.removeItem(
                    `shipsafe.commitAnalysis:${user.id}:${selectedRepository.githubRepoId}`,
                  );
                  window.localStorage.removeItem(
                    `shipsafe.releaseWorkspace:${user.id}:${selectedRepository.githubRepoId}`,
                  );
                  setRepositories((current) =>
                    current.map((item) => ({ ...item, selected: false })),
                  );
                  setAnalysis(null);
                  setAnalysisError(null);
                  setVersionProposal(null);
                  setVersionOverride("");
                  setVersionTag(null);
                  setVersionError(null);
                  setGeneratedChangelog("");
                  setChangelogText("");
                  setChangelogEdited(false);
                  setChangelogError(null);
                  navigateTo("repositories");
                }}
                onDraftSaved={() => setHistoryRefreshKey((value) => value + 1)}
                onPublishingChange={setReleasePublishing}
              />
            </section>
          )}

        {currentPage === "repositories" && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
            <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-lg font-semibold">GitHub repositories</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Select the repository you want to use.
                </p>
              </div>

              <form
                role="search"
                className="flex w-full gap-2 sm:max-w-md"
                onSubmit={(event) => {
                  event.preventDefault();
                  setQuery((current) => current.trim());
                  setRepositoryRetryKey((value) => value + 1);
                }}
              >
                <label className="min-w-0 flex-1">
                  <span className="sr-only">Search repositories</span>
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search repositories..."
                    autoComplete="off"
                    className="w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
                  />
                </label>
                <button
                  type="submit"
                  className="shrink-0 rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
                >
                  Search
                </button>
              </form>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-5 flex flex-col gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200 sm:flex-row sm:items-center sm:justify-between"
              >
                <span>{error}</span>
                {githubReconnectRequired ? (
                  <a
                    href="/auth/github"
                    className="font-medium text-red-100 underline underline-offset-4"
                  >
                    Reconnect GitHub
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => setRepositoryRetryKey((value) => value + 1)}
                    className="font-medium text-red-100 underline underline-offset-4"
                  >
                    Try again
                  </button>
                )}
              </div>
            )}

            {loading ? (
              <div role="status" aria-label="Loading repositories" className="space-y-4">
                <span className="sr-only">Loading your repositories...</span>
                {Array.from({ length: 5 }, (_, index) => (
                  <div
                    key={index}
                    className="flex flex-col gap-4 border-b border-slate-800 py-5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="loading-skeleton h-4 w-48 max-w-full" />
                      <div className="loading-skeleton mt-3 h-3 w-32" />
                    </div>
                    <div className="loading-skeleton h-9 w-36 rounded-lg" />
                  </div>
                ))}
              </div>
            ) : error ? null : repositories.length === 0 ? (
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

                    <div className="flex flex-wrap items-center gap-2">
                      {repository.selected && (
                        <button
                          type="button"
                          disabled
                          className="rounded-lg border border-cyan-400/20 bg-cyan-400/10 px-4 py-2 text-sm font-medium text-cyan-300"
                        >
                          Currently selected
                        </button>
                      )}
                      {repository.selected ? (
                        <button
                          type="button"
                          onClick={handleUnselectRepository}
                          disabled={analysisLoading || releasePublishing}
                          className="rounded-lg border border-red-400/30 px-4 py-2 text-sm font-medium text-red-300 transition hover:bg-red-400/10 disabled:opacity-50"
                        >
                          Unselect repository
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleSelect(repository)}
                          disabled={selectingId !== null || releasePublishing}
                          className="rounded-lg border border-cyan-400/30 px-4 py-2 text-sm font-medium text-cyan-300 transition hover:bg-cyan-400/10 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {selectingId === repository.githubRepoId
                            ? "Selecting..."
                            : "Select repository"}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {currentPage === "release" && !selectedRepository && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-8 text-center">
            <h2 className="text-lg font-semibold">Choose a repository to get started</h2>
            <p className="mt-2 text-sm text-slate-400">
              Select a GitHub repository before analyzing commits or preparing a release.
            </p>
            <button
              type="button"
              onClick={() => navigateTo("repositories")}
              className="mt-5 rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
            >
              Browse repositories
            </button>
          </section>
        )}

        {["history", "manage-history", "drafts", "archived"].includes(currentPage) && (
          <ReleaseHistory view={currentPage as ReleaseHistoryView} refreshKey={historyRefreshKey} />
        )}
      </div>
      <footer className="border-t border-slate-800 bg-slate-900/50">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-6 py-6 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} ShipSafe</span>
          <span>Safer releases, with you in control.</span>
          <nav aria-label="Footer links" className="flex flex-wrap gap-x-4 gap-y-2">
            <a href="/privacy" className="hover:text-cyan-300">
              Privacy policy
            </a>
            <a
              href="https://github.com/yuvaanpandey10/ShipSafe"
              target="_blank"
              rel="noreferrer"
              className="hover:text-cyan-300"
            >
              GitHub project
            </a>
            <a
              href="https://github.com/yuvaanpandey10/ShipSafe/blob/main/docs/user-guide.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-cyan-300"
            >
              User guide
            </a>
          </nav>
        </div>
      </footer>
    </main>
  );
}
