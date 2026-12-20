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

const benefits = [
  {
    number: "01",
    title: "Understand every change",
    description: "Review commits and see what is going into your next release.",
  },
  {
    number: "02",
    title: "Catch release risks",
    description: "Check readiness, CI, branch state, and tag availability first.",
  },
  {
    number: "03",
    title: "Publish only when ready",
    description: "Review the version and notes, then explicitly approve publishing.",
  },
];

export default function SignInPage({ error }: SignInPageProps) {
  const message = error
    ? (errorMessages[error] ?? "Sign-in could not be completed. Please try again.")
    : null;

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#070d1b] px-5 py-12 text-slate-100 sm:px-8">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_0%,_rgba(8,145,178,0.17),_transparent_48%)]"
      />
      <div className="relative mx-auto w-full max-w-5xl">
        <header className="mb-10 flex items-center justify-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-cyan-300/25 bg-cyan-300/10 text-xl font-bold text-cyan-200 shadow-lg shadow-cyan-950/30">
            S
          </div>
          <span className="text-xl font-semibold tracking-tight text-white">ShipSafe</span>
        </header>

        <section className="mx-auto w-full max-w-xl rounded-3xl border border-slate-800 bg-slate-900/85 p-7 shadow-2xl shadow-black/35 sm:p-10">
          <div className="mx-auto mb-7 flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-300/20 bg-cyan-300/10 text-cyan-200">
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="h-7 w-7 fill-none stroke-current"
              strokeWidth="1.7"
            >
              <path d="M12 3 19 6v5c0 4.5-2.8 7.8-7 10-4.2-2.2-7-5.5-7-10V6l7-3Z" />
              <path d="m9 12 2 2 4-4" />
            </svg>
          </div>
          <div className="text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-cyan-300">
              Safer releases start here
            </p>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Welcome to ShipSafe
            </h1>
            <p className="mx-auto mt-4 max-w-sm text-sm leading-6 text-slate-400 sm:text-base">
              Review your GitHub changes, check release readiness, and publish with confidence.
              You stay in control at every step.
            </p>
          </div>

          {message && (
            <div
              role="alert"
              className="mt-7 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm leading-6 text-red-200"
            >
              {message}
            </div>
          )}

          <a
            href="/auth/github"
            className="mt-8 flex w-full items-center justify-center gap-3 rounded-xl bg-white px-5 py-4 font-semibold text-slate-950 shadow-lg shadow-black/20 transition hover:bg-slate-200 focus:outline-none focus:ring-2 focus:ring-cyan-400 focus:ring-offset-2 focus:ring-offset-slate-900"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="h-5 w-5 fill-current"
            >
              <path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.55.1.76-.24.76-.53v-2.08c-3.1.67-3.75-1.32-3.75-1.32-.5-1.29-1.24-1.63-1.24-1.63-1.01-.69.08-.68.08-.68 1.12.08 1.71 1.15 1.71 1.15 1 .1.77 2.5 3.32 1.77.1-.72.39-1.21.7-1.49-2.48-.28-5.09-1.24-5.09-5.52 0-1.22.44-2.22 1.15-3-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.05 1.15a10.6 10.6 0 0 1 5.55 0c2.11-1.45 3.05-1.15 3.05-1.15.61 1.54.23 2.68.11 2.96.72.78 1.15 1.78 1.15 3 0 4.29-2.61 5.24-5.1 5.51.4.35.75 1.03.75 2.08V22c0 .29.2.63.77.52A11.1 11.1 0 0 0 12 .9Z" />
            </svg>
            Continue with GitHub
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="h-4 w-4 fill-none stroke-current"
              strokeWidth="2"
            >
              <path d="M5 12h14m-6-6 6 6-6 6" />
            </svg>
          </a>

          <div className="mt-6 flex items-start justify-center gap-2 text-center text-xs leading-5 text-slate-500">
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 fill-none stroke-current"
              strokeWidth="1.7"
            >
              <rect x="5" y="10" width="14" height="11" rx="2" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3" />
            </svg>
            <span>Sign in securely with GitHub. ShipSafe never receives your GitHub password.</span>
          </div>
        </section>

        <section
          aria-label="How ShipSafe helps"
          className="mt-12 grid gap-4 sm:grid-cols-3"
        >
          {benefits.map((benefit) => (
            <article
              key={benefit.number}
              className="rounded-2xl border border-slate-800/80 bg-slate-900/45 p-5"
            >
              <p className="text-xs font-semibold tracking-widest text-cyan-300">{benefit.number}</p>
              <h2 className="mt-3 text-sm font-semibold text-slate-100">{benefit.title}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-400">{benefit.description}</p>
            </article>
          ))}
        </section>

        <footer className="mt-10 text-center text-xs text-slate-600">
          © {new Date().getFullYear()} ShipSafe · Safer releases, with you in control.
        </footer>
      </div>
    </main>
  );
}
