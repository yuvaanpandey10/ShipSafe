interface SignInPageProps {
  error?: string | null;
}

const errorMessages: Record<string, string> = {
  access_denied: "GitHub sign-in was cancelled. You can try again.",
  invalid_request: "The sign-in request was invalid. Please try again.",
  invalid_state: "The sign-in session expired or could not be verified. Please try again.",
  github_unavailable: "GitHub is temporarily unavailable. Please try again.",
  server_error: "Something went wrong while signing you in. Please try again.",
};

export default function SignInPage({ error }: SignInPageProps) {
  const message = error
    ? (errorMessages[error] ?? "Sign-in could not be completed. Please try again.")
    : null;

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-950 px-6 py-12 text-slate-100">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-cyan-950/40 via-slate-950 to-slate-950" />

      <section className="relative w-full max-w-md">
        <div className="mb-10 text-center">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-400/20 bg-cyan-400/10 text-2xl font-bold text-cyan-300 shadow-lg shadow-cyan-950/30">
            S
          </div>
          <h1 className="text-3xl font-bold tracking-tight">ShipSafe</h1>
          <p className="mt-3 text-sm leading-6 text-slate-400">
            Ship releases safely. Nothing publishes without you.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-8 shadow-2xl shadow-black/20">
          <h2 className="text-xl font-semibold">Welcome back</h2>
          <p className="mt-2 text-sm text-slate-400">
            Connect your GitHub account to manage your repositories.
          </p>

          {message && (
            <div
              role="alert"
              className="mt-6 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
            >
              {message}
            </div>
          )}

          <a
            href="/auth/github"
            className="mt-8 flex w-full items-center justify-center gap-3 rounded-lg bg-white px-5 py-3 font-semibold text-slate-950 transition hover:bg-slate-200 focus:outline-none focus:ring-2 focus:ring-cyan-400 focus:ring-offset-2 focus:ring-offset-slate-900"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 fill-current">
              <path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.55.1.76-.24.76-.53v-2.08c-3.1.67-3.75-1.32-3.75-1.32-.5-1.29-1.24-1.63-1.24-1.63-1.01-.69.08-.68.08-.68 1.12.08 1.71 1.15 1.71 1.15 1 .1.77 2.5 3.32 1.77.1-.72.39-1.21.7-1.49-2.48-.28-5.09-1.24-5.09-5.52 0-1.22.44-2.22 1.15-3-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.05 1.15a10.6 10.6 0 0 1 5.55 0c2.11-1.45 3.05-1.15 3.05-1.15.61 1.54.23 2.68.11 2.96.72.78 1.15 1.78 1.15 3 0 4.29-2.61 5.24-5.1 5.51.4.35.75 1.03.75 2.08V22c0 .29.2.63.77.52A11.1 11.1 0 0 0 12 .9Z" />
            </svg>
            Continue with GitHub
          </a>

          <p className="mt-6 text-center text-xs leading-5 text-slate-500">
            By continuing, you authorize ShipSafe to connect to your GitHub account.
          </p>
        </div>

        <p className="mt-8 text-center text-xs text-slate-600">
          Secure repository management. You stay in control.
        </p>
      </section>
    </main>
  );
}
