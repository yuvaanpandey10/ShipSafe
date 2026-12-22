import { Suspense, useCallback, useEffect, useState } from "react";
import { motion } from "motion/react";
import { ApiError, api, type ReleaseDetail, type Repository, type User } from "./api/client";
import DashboardPage from "./pages/DashboardPage";
import SignInPage from "./pages/SignInPage";
import ReleaseDetailPage from "./pages/ReleaseDetailPage";
import PrivacyPolicyPage from "./pages/PrivacyPolicyPage";

function WorkspaceLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-300">
      <div className="text-center">
        <span
          className="loading-spinner mx-auto h-8 w-8 border-2 border-slate-700 border-t-cyan-400 text-cyan-400"
          aria-hidden="true"
        />
        <p className="mt-4 text-sm" role="status" aria-live="polite">
          Preparing your ShipSafe workspace...
        </p>
      </div>
    </main>
  );
}

export interface AppInitialData {
  user: User | null;
  pathname: string;
  error: string | null;
  repositories?: Repository[];
  release?: ReleaseDetail;
  releaseError?: string | null;
}

export default function App({ initialData }: { initialData?: AppInitialData } = {}) {
  const [user, setUser] = useState<User | null>(initialData?.user ?? null);
  const [loading, setLoading] = useState(initialData === undefined);
  const [error, setError] = useState<string | null>(null);
  const [githubReconnectRequired, setGithubReconnectRequired] = useState(false);

  const loadUser = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const currentUser = await api.getMe();
      setUser(currentUser);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        setUser(null);
      } else {
        setError(cause instanceof Error ? cause.message : "Unable to connect to ShipSafe.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialData === undefined) void loadUser();
  }, [loadUser, initialData]);

  useEffect(() => {
    const handleGitHubReconnectRequired = () => setGithubReconnectRequired(true);
    window.addEventListener("shipsafe:github-reconnect-required", handleGitHubReconnectRequired);
    return () =>
      window.removeEventListener(
        "shipsafe:github-reconnect-required",
        handleGitHubReconnectRequired,
      );
  }, []);

  async function handleLogout() {
    await api.logout();
    setUser(null);
    setError(null);
  }

  const path = (initialData?.pathname ?? window.location.pathname).replace(/\/+$/, "") || "/";
  const dashboardPaths = new Set([
    "/",
    "/home",
    "/contact",
    "/privacy",
    "/repositories",
    "/release",
    "/history",
    "/manage-history",
    "/drafts",
    "/archived",
    "/sign-in",
  ]);
  const releaseMatch = path.match(/^\/releases\/([^/]+)$/);
  const releaseId = releaseMatch?.[1];
  const isKnownPath = dashboardPaths.has(path) || Boolean(releaseId);

  useEffect(() => {
    const pageTitles: Record<string, string> = {
      "/": "Dashboard",
      "/home": "Dashboard",
      "/contact": "Contact",
      "/privacy": "Privacy policy",
      "/repositories": "Repositories",
      "/release": "Release workspace",
      "/history": "Published history",
      "/manage-history": "Manage history",
      "/drafts": "Release drafts",
      "/archived": "Archived releases",
    };
    const pageDescriptions: Record<string, string> = {
      "/": "Manage GitHub repositories and prepare safer software releases with ShipSafe.",
      "/home": "Manage GitHub repositories and prepare safer software releases with ShipSafe.",
      "/contact": "Get help, report an issue, or suggest an improvement for ShipSafe.",
      "/privacy": "Learn how ShipSafe collects, uses, stores, and protects information.",
      "/repositories": "Search and select GitHub repositories for safe release preparation.",
      "/release": "Analyze commits, review release readiness, and publish with human confirmation.",
      "/history": "Browse published GitHub releases tracked by ShipSafe.",
      "/manage-history": "Manage saved ShipSafe release records.",
      "/drafts": "Resume saved release drafts in ShipSafe.",
      "/archived": "Browse and restore archived ShipSafe release records.",
    };
    const title = isKnownPath
      ? releaseId
        ? "Release details"
        : (pageTitles[path] ?? "ShipSafe")
      : "Page not found";
    document.title = `${title} | ShipSafe`;
    let description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!description) {
      description = document.createElement("meta");
      description.name = "description";
      document.head.append(description);
    }
    description.content = isKnownPath
      ? (pageDescriptions[path] ?? "Review and manage a GitHub release with ShipSafe.")
      : "The page you requested could not be found in ShipSafe.";
  }, [path, isKnownPath, releaseId]);

  if (loading) {
    return <WorkspaceLoading />;
  }

  if (error) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-slate-100">
        <section className="max-w-md text-center">
          <h1 className="text-2xl font-bold">Unable to connect</h1>
          <p className="mt-3 text-sm text-slate-400">{error}</p>
          <button
            type="button"
            onClick={() => void loadUser()}
            className="mt-6 rounded-lg bg-cyan-400 px-5 py-2.5 font-semibold text-slate-950 hover:bg-cyan-300"
          >
            Try again
          </button>
        </section>
      </main>
    );
  }

  if (!isKnownPath) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-slate-100">
        <section className="max-w-md text-center">
          <p className="text-sm font-semibold uppercase tracking-wider text-cyan-300">404</p>
          <h1 className="mt-2 text-2xl font-bold">Page not found</h1>
          <p className="mt-3 text-sm text-slate-400">
            This ShipSafe page does not exist. Check the address or return to your workspace.
          </p>
          <a
            className="mt-5 inline-block rounded-lg bg-cyan-500 px-4 py-2.5 font-semibold text-slate-950 hover:bg-cyan-400"
            href="/"
          >
            Return to ShipSafe
          </a>
        </section>
      </main>
    );
  }

  if (path === "/privacy") {
    return (
      <Suspense fallback={<WorkspaceLoading />}>
        <motion.div
          key={path}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        >
          <PrivacyPolicyPage />
        </motion.div>
      </Suspense>
    );
  }

  if (!user) {
    const signInError = initialData?.error ?? null;
    return (
      <Suspense fallback={<WorkspaceLoading />}>
        <motion.div
          key={path}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        >
          <SignInPage error={signInError} />
        </motion.div>
      </Suspense>
    );
  }

  if (releaseId) {
    return (
      <Suspense fallback={<WorkspaceLoading />}>
        <motion.div
          key={path}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        >
          <ReleaseDetailPage
            releaseId={decodeURIComponent(releaseId)}
            initialRelease={initialData?.release}
            initialError={initialData?.releaseError}
          />
        </motion.div>
      </Suspense>
    );
  }

  if (dashboardPaths.has(path)) {
    return (
      <>
        <Suspense fallback={<WorkspaceLoading />}>
          <motion.div
            key={path}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          >
            <DashboardPage
              user={user}
              onLogout={handleLogout}
              initialPathname={path}
              initialRepositories={initialData?.repositories}
            />
          </motion.div>
        </Suspense>
        {githubReconnectRequired && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 px-5 py-8 backdrop-blur-sm"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="github-reconnect-title"
            aria-describedby="github-reconnect-description"
          >
            <section className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-7 text-center shadow-2xl">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-cyan-300/10 text-cyan-200">
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  className="h-6 w-6 fill-none stroke-current"
                  strokeWidth="1.7"
                >
                  <path d="M12 3 19 6v5c0 4.5-2.8 7.8-7 10-4.2-2.2-7-5.5-7-10V6l7-3Z" />
                  <path d="M12 8v4m0 4h.01" />
                </svg>
              </div>
              <h1 id="github-reconnect-title" className="mt-4 text-xl font-bold text-slate-100">
                Reconnect your GitHub account
              </h1>
              <p
                id="github-reconnect-description"
                className="mt-3 text-sm leading-6 text-slate-300"
              >
                Your ShipSafe session is still active, but your GitHub authorization has expired or
                been revoked. Reconnect GitHub to continue using repository and release features.
                Your ShipSafe account and saved release history are preserved.
              </p>
              <a
                href="/auth/github"
                className="mt-6 flex w-full items-center justify-center rounded-xl bg-cyan-400 px-5 py-3 font-semibold text-slate-950 transition hover:bg-cyan-300 focus:outline-none focus:ring-2 focus:ring-cyan-300 focus:ring-offset-2 focus:ring-offset-slate-900"
              >
                Reconnect GitHub
              </a>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="mt-3 w-full rounded-xl border border-slate-600 px-5 py-3 font-semibold text-slate-200 transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-cyan-300"
              >
                Log out of ShipSafe
              </button>
            </section>
          </div>
        )}
      </>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-slate-100">
      <section className="text-center">
        <h1 className="text-2xl font-bold">Page not found</h1>
        <a className="mt-4 inline-block text-cyan-300 underline" href="/">
          Return home
        </a>
      </section>
    </main>
  );
}
