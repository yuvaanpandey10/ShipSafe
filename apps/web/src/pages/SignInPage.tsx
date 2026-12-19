interface SignInPageProps {
  error?: string | null;
}

const errorMessages: Record<string, string> = {
  access_denied: "GitHub sign-in was cancelled. You can try again.",
  invalid_request: "The sign-in request was invalid. Please try again.",
  invalid_state:
    "The sign-in session expired or could not be verified. Please try again.",
  github_unavailable: "GitHub is temporarily unavailable. Please try again.",
  server_error: "Something went wrong while signing you in. Please try again.",
};

export default function SignInPage({ error }: SignInPageProps) {
  const message = error
    ? (errorMessages[error] ??
      "Sign-in could not be completed. Please try again.")
    : null;

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-950 px-5 py-8 text-slate-100 sm:px-8">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-cyan-950/40 via-slate-950 to-slate-950" />

      <div className="relative grid w-full max-w-6xl overflow-hidden rounded-3xl border border-slate-800 bg-slate-900/70 shadow-2xl shadow-black/30 lg:min-h-[680px] lg:grid-cols-[1.08fr_0.92fr]">
        <aside className="relative hidden min-h-[680px] overflow-hidden bg-[#10283e] lg:block">
          <img
            src="/signin-visual.svg"
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#071b2b]/95 via-[#0b2638]/25 to-[#0b2638]/15" />
          <div className="relative flex h-full flex-col justify-between p-12 xl:p-14">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-cyan-300/30 bg-cyan-300/10 text-xl font-bold text-cyan-200">
                S
              </div>
              <span className="text-lg font-semibold tracking-wide text-white">
                ShipSafe
              </span>
            </div>

            <div className="max-w-lg pb-2">
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-cyan-200/25 bg-cyan-200/10 px-3 py-1.5 text-xs font-medium tracking-wide text-cyan-100">
                <span className="h-1.5 w-1.5 rounded-full bg-cyan-300" />
                RELEASE WITH CONFIDENCE
              </div>
              <h1 className="text-4xl font-bold leading-tight tracking-tight text-white xl:text-5xl">
                Ship with confidence.
                <span className="block text-cyan-200">
                  Stay in control.
                </span>
              </h1>
              <p className="mt-5 max-w-md text-base leading-7 text-slate-200/85">
                A safer way to review and manage your GitHub releases. Every
                publish stays in your hands.
              </p>
              <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm text-slate-200/90">
                <span className="flex items-center gap-2">
                  <span className="text-cyan-300">✓</span>
                  Clear release checks
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-cyan-300">✓</span>
                  You approve every publish
                </span>
              </div>
            </div>
          </div>
        </aside>

        <section className="flex items-center justify-center px-6 py-12 sm:px-10 lg:px-12">
          <div className="w-full max-w-md">
            <div className="mb-10 text-center">
              <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-400/20 bg-cyan-400/10 text-2xl font-bold text-cyan-300 shadow-lg shadow-cyan-950/30">
                S
              </div>
              <h2 className="text-3xl font-bold tracking-tight">
                Welcome back
              </h2>
              <p className="mt-3 text-sm leading-6 text-slate-400">
                Connect your GitHub account to manage your repositories.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-8 shadow-xl shadow-black/20">
              {message && (
                <div
                  role="alert"
                  className="mb-6 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
                >
                  {message}
                </div>
              )}

              <a
                href="/auth/github"
                className="flex w-full items-center justify-center gap-3 rounded-lg bg-white px-5 py-3 font-semibold text-slate-950 transition hover:bg-slate-200 focus:outline-none focus:ring-2 focus:ring-cyan-400 focus:ring-offset-2 focus:ring-offset-slate-900"
              >
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  className="h-5 w-5 fill-current"
                >
                  <path
                    d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.55.1.76-.24.76-.53v-2.08c-3.1.67-3.75-1.32-3.75-1.32-.5-1.29-1.24-1.63-1.24-1.63-1.01-.69.08-.68.08-.68 1.12.08 1.71 1.15 1.71 1.15 1 .1.77 2.5 3.32 1.77.1-.72.39-1.21.7-1.49-2.48-.28-5.09-1.24-5.09-5.52 0-1.22.44-2.22 1.15-3-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.05 1.15a10.6 10.6 0 0 1 5.55 0c2.11-1.45 3.05-1.15 3.05-1.15.61 1.54.23 2.68.11 2.96.72.78 1.15 1.78 1.15 3 0 4.29-2.61 5.24-5.1 5.51.4.35.75 1.03.75 2.08V22c0 .29.2.63.77.52A11.1 11.1 0 0 0 12 .9Z"
                  />
                </svg>
                Continue with GitHub
              </a>

              <p className="mt-6 text-center text-xs leading-5 text-slate-500">
                By continuing, you authorize ShipSafe to connect to your GitHub
                account.
              </p>
            </div>

            <p className="mt-8 text-center text-xs text-slate-600">
              Secure repository management. You stay in control.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
