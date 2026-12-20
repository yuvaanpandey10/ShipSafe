export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-slate-950 px-5 py-12 text-slate-100 sm:px-8">
      <div className="mx-auto w-full max-w-3xl">
        <header className="mb-8">
          <a href="/" className="text-sm font-semibold text-cyan-300 hover:text-cyan-200">
            ← Back to ShipSafe
          </a>
        </header>
        <article className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 shadow-xl sm:p-10">
          <p className="text-xs font-semibold uppercase tracking-widest text-cyan-300">Legal</p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">Privacy policy</h1>
          <p className="mt-3 text-sm text-slate-500">Effective date: December 20, 2026</p>
          <p className="mt-6 leading-7 text-slate-300">
            This policy explains how ShipSafe handles information when you use the ShipSafe
            application to review GitHub repositories and prepare releases.
          </p>
          <div className="mt-8 space-y-8 text-sm leading-7 text-slate-300">
            <section>
              <h2 className="text-lg font-semibold text-slate-100">1. Information we handle</h2>
              <p className="mt-2">
                When you sign in, ShipSafe receives account information made available by GitHub,
                such as your GitHub username, account identifier, and profile avatar. To provide
                release workflows, ShipSafe accesses public repository information, including
                repository details, branches, commits, tags, and releases. Release reviews, drafts,
                and published release records may be stored when you use those features. ShipSafe
                also processes session information and technical information included in requests to
                operate and secure the service.
              </p>
            </section>
            <section>
              <h2 className="text-lg font-semibold text-slate-100">2. How we use information</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>Authenticate you and maintain your signed-in session.</li>
                <li>Display repositories and review commits and release readiness.</li>
                <li>Prepare release versions, notes, drafts, and release history.</li>
                <li>Publish a Git tag or GitHub Release only after your explicit confirmation.</li>
                <li>Protect, troubleshoot, and maintain ShipSafe.</li>
              </ul>
            </section>
            <section>
              <h2 className="text-lg font-semibold text-slate-100">3. GitHub access</h2>
              <p className="mt-2">
                Sign-in is provided by GitHub OAuth. ShipSafe requests the <code>public_repo</code>
                permission, which allows read and write access to public repository resources. This
                permission is not limited to read-only access or to a single selected repository.
                ShipSafe does not receive your GitHub password. Its server stores GitHub access
                tokens in encrypted form and does not return those tokens to your browser. You can
                review or revoke ShipSafe's authorization in your GitHub account settings.
              </p>
            </section>
            <section>
              <h2 className="text-lg font-semibold text-slate-100">4. Storage and security</h2>
              <p className="mt-2">
                ShipSafe stores application data in a PostgreSQL database. Session identifiers are
                stored as hashes, and session cookies are configured as HTTP-only and SameSite. In
                production, session cookies are also configured to use Secure connections. GitHub
                access tokens are encrypted at rest by the application. These safeguards reduce risk
                but cannot guarantee absolute security.
              </p>
            </section>
            <section>
              <h2 className="text-lg font-semibold text-slate-100">5. Service providers</h2>
              <p className="mt-2">
                ShipSafe relies on GitHub for authentication and repository operations, and on
                hosting and database infrastructure providers to run the application and store its
                data. Those providers process information as needed to provide their services and
                are subject to their own privacy terms.
              </p>
            </section>
            <section>
              <h2 className="text-lg font-semibold text-slate-100">6. Retention and deletion</h2>
              <p className="mt-2">
                Session records expire after seven days. Repository and release workflow records are
                retained to support the application's history and draft features. To request
                deletion of information associated with your ShipSafe account, contact us at the
                address below. Revoking GitHub authorization prevents future access through that
                authorization, but may not by itself delete information already stored by ShipSafe.
              </p>
            </section>
            <section>
              <h2 className="text-lg font-semibold text-slate-100">7. Your choices</h2>
              <p className="mt-2">
                You may stop using ShipSafe and revoke its GitHub authorization at any time. You may
                also contact us with questions or requests about information associated with your
                account.
              </p>
            </section>
            <section>
              <h2 className="text-lg font-semibold text-slate-100">8. Children's privacy</h2>
              <p className="mt-2">
                ShipSafe is a developer tool and is not intended for children under 13. We do not
                knowingly seek to collect personal information from children under 13.
              </p>
            </section>
            <section>
              <h2 className="text-lg font-semibold text-slate-100">9. Changes to this policy</h2>
              <p className="mt-2">
                We may update this policy as ShipSafe changes. The effective date at the top of this
                page indicates when the current version took effect.
              </p>
            </section>
            <section>
              <h2 className="text-lg font-semibold text-slate-100">10. Contact</h2>
              <p className="mt-2">
                For privacy questions or data-related requests, email{" "}
                <a
                  href="mailto:yuvaandev10@gmail.com"
                  className="font-medium text-cyan-300 underline underline-offset-4 hover:text-cyan-200"
                >
                  yuvaandev10@gmail.com
                </a>
                .
              </p>
            </section>
          </div>
        </article>
        <footer className="py-8 text-center text-xs text-slate-600">
          © {new Date().getFullYear()} ShipSafe
        </footer>
      </div>
    </main>
  );
}
