# Security Policy

ShipSafe handles GitHub authorization and can create Git tags and GitHub Releases. Please report security issues responsibly.

## Supported versions

ShipSafe is currently pre-1.0.0 and under active development. The latest `main` branch is the only development line receiving security fixes. There is not yet a production support or patch-version SLA.

## Reporting a vulnerability

**Do not open a public GitHub issue or pull request for an undisclosed vulnerability.**

1. If GitHub private vulnerability reporting is enabled for this repository, use the repository's **Security → Report a vulnerability** flow.
2. If private vulnerability reporting is not available, contact the repository maintainers privately through GitHub. Do not post exploit details, credentials, tokens, or personal data publicly.
3. Include the affected commit or version, impact, reproduction steps, and any safe proof of concept. Redact real access tokens, session cookies, repository secrets, and user data.

Please allow maintainers a reasonable opportunity to investigate and prepare a fix before public disclosure. No fixed response-time SLA is promised while this is a single-maintainer project.

## Scope

Examples of in-scope issues include:

- Authentication, OAuth state validation, session fixation, or session-cookie weaknesses.
- Exposure or misuse of GitHub access tokens or the token-encryption key.
- Authorization bypass, cross-owner repository/release access, or private data exposure.
- A way to create or alter Git tags/releases without explicit confirmation or fresh server-side validation.
- Idempotency, concurrency, or recovery flaws that can create conflicting or unintended releases.
- Injection, cross-site scripting, CSRF/origin-policy weaknesses, or unsafe handling of untrusted GitHub data.
- Secrets or sensitive provider responses exposed through logs, errors, or build artifacts.

## Safe-harbor expectations

- Test only against accounts and repositories you own or have explicit permission to assess.
- Do not access, modify, or delete another user's data or releases.
- Do not perform denial-of-service, spam, social engineering, or destructive testing.
- Stop testing and report promptly if you encounter real user data or credentials.

We will assess reports in good faith and work toward a safe fix and coordinated disclosure.
