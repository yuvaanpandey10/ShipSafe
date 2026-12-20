import { useCallback, useEffect, useState } from "react";
import { ApiError, api, type User } from "./api/client";
import DashboardPage from "./pages/DashboardPage";
import SignInPage from "./pages/SignInPage";
import ReleaseDetailPage from "./pages/ReleaseDetailPage";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
    void loadUser();
  }, [loadUser]);

  async function handleLogout() {
    await api.logout();
    setUser(null);
    setError(null);
  }

  if (loading) {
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

  if (!user) {
    const signInError = new URLSearchParams(window.location.search).get("error");
    return <SignInPage error={signInError} />;
  }

  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  const dashboardPaths = new Set([
    "/",
    "/home",
    "/contact",
    "/repositories",
    "/release",
    "/history",
    "/manage-history",
    "/drafts",
    "/archived",
  ]);
  const releaseMatch = path.match(/^\/releases\/([^/]+)$/);
  const releaseId = releaseMatch?.[1];
  if (releaseId) {
    return <ReleaseDetailPage releaseId={decodeURIComponent(releaseId)} />;
  }

  if (dashboardPaths.has(path)) {
    return <DashboardPage user={user} onLogout={handleLogout} />;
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
