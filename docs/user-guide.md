# ShipSafe User Guide

Welcome to ShipSafe. This guide explains what the application does, how to use it from your first sign-in through publishing a release, and what to do when something goes wrong.

## 1. What ShipSafe is

ShipSafe is a safety-first release assistant for GitHub repositories. It helps maintainers inspect changes, check whether a repository is ready to release, prepare a semantic version and changelog, and publish a GitHub Release only after a deliberate human confirmation.

ShipSafe is designed to reduce common release mistakes:

- Publishing from the wrong branch or commit.
- Missing failed or incomplete CI checks.
- Reusing a release tag that already exists.
- Forgetting changes since the previous release.
- Writing incomplete or inconsistent release notes.
- Publishing before reviewing warnings and release readiness.

ShipSafe guides and records the workflow; it does not replace code review, tests, or your team's release policy.

## 2. What ShipSafe does

The main workflow is:

1. Sign in using GitHub OAuth.
2. Browse and select a GitHub repository.
3. Analyze the repository's commit history.
4. Review readiness information and any blocking or warning conditions.
5. Review the proposed semantic version and validate an override if needed.
6. Review and edit the generated Markdown changelog.
7. Complete the final safety review and explicitly authorize publishing.
8. Inspect the saved release in release history.

Other workspace areas let you browse repositories, published history, saved drafts, and archived release records.

### Safety model

- ShipSafe uses a server-side session and keeps GitHub access tokens on the server; tokens are not sent to the browser.
- The server rechecks the saved release intent and current GitHub state before GitHub writes.
- Blocking readiness failures prevent publishing.
- Creating a Git tag or GitHub Release requires the explicit confirmation step in the final review.
- Saving a draft is not publishing and does not create a GitHub tag.

## 3. Before you start

You need:

- A GitHub account.
- Access to a repository you are authorized to release.
- A repository with a default branch and commit history.
- CI configured if you want ShipSafe to inspect CI readiness.
- Permission to authorize ShipSafe's requested GitHub OAuth access.

**Current project limitation:** the current OAuth setup requests the `public_repo` scope. The current MVP supports public repositories; it is not a fine-grained, read-only permission grant. Review the GitHub authorization screen before approving access. Use a dedicated test repository while evaluating ShipSafe.

## 4. First-time setup

1. Open the ShipSafe application URL.
2. On the welcome screen, choose **Continue with GitHub**.
3. Review the permissions shown by GitHub.
4. Approve access if you are comfortable with the requested permissions.
5. GitHub redirects you back to ShipSafe.
6. When your workspace loads, open **Repositories**.
7. Find the repository you want to work with and select it.

If GitHub sign-in is cancelled, return to ShipSafe and try again. If the callback reports an expired or invalid sign-in session, restart sign-in from the welcome screen rather than reusing an old callback URL.

## 5. Select a repository

1. Open **Repositories** from the workspace navigation.
2. Use the repository search field if your list is long.
3. Check the repository name and default branch.
4. Select the repository you intend to release.
5. ShipSafe opens the release workspace for that repository.

Only one repository is the active selection for the current release workflow. If you change repositories, check the selected repository name before analyzing commits or publishing.

## 6. Analyze commits

1. Open **Release workspace**.
2. Confirm the selected repository is correct.
3. Choose **Analyze commits**.
4. Wait for the analysis request to finish.
5. Review the commit list, summary, latest release tag, and any analysis errors.

ShipSafe uses commit information to identify changes and help propose a semantic version. Conventional Commit messages (for example, `feat:`, `fix:`, and breaking-change markers) provide the clearest versioning signals. Poorly structured commit messages may be classified as non-conventional and may produce less precise summaries.

For a large repository, analysis may take longer. Keep the page open while it runs. If it fails, use the error and retry guidance below; do not assume an empty result means there were no changes.

## 7. Check release readiness

Review the readiness results carefully. Depending on the repository and current GitHub state, checks can include:

- The selected repository and target branch.
- The exact commit that would be released.
- CI/check status.
- Whether the release tag is available.
- Changes since the previous release.
- Other conditions required by the current release workflow.

Use **Re-check readiness** after addressing a reported issue or when you need to refresh the result. A warning is not the same as a pass. Read the explanation and resolve blocking conditions before continuing.

If CI is still running, wait for it to finish and re-check. If CI failed, open the relevant GitHub Actions run, inspect the failed job and logs, fix the underlying problem, push the fix, and wait for CI to pass before retrying readiness.

## 8. Review the version

ShipSafe proposes a semantic version based on the changes it analyzed.

Semantic versioning generally means:

- **Patch**: backward-compatible fixes.
- **Minor**: backward-compatible new functionality.
- **Major**: breaking changes.

Review the proposal rather than accepting it automatically. If you enter an override, choose **Validate override** and resolve any validation message. Check the displayed release tag before continuing. Do not use a version that conflicts with an existing tag.

For a first release, follow the baseline choice shown in the workspace and your project's versioning policy.

## 9. Review and edit the changelog

1. Read the generated **Changelog draft**.
2. Check that the features, fixes, and breaking changes accurately describe the commits.
3. Edit the Markdown directly in the text area if needed.
4. Keep the notes factual and user-facing. Remove internal-only details and anything that should not be published.
5. If you need to restore the generated version, use **Regenerate / discard edits**.

The generated draft is a starting point, not a substitute for human review. If it says **No changes to include** but you expect changes, verify the selected repository, latest release tag, analyzed commit list, and whether there are actually commits after that tag. If there are commits but the draft is still empty, treat it as a generation issue and follow the troubleshooting section.

## 10. Final review and publish

Publishing is the consequential step. Do not rush it.

1. Read the final safety review and readiness result.
2. Confirm the repository, branch, commit, version, and release tag.
3. Read the changelog one last time.
4. Resolve all blocking readiness failures.
5. Acknowledge the review statement only after you have actually reviewed the repository, version, commit, changelog, and readiness result.
6. Choose the explicit publish action.
7. Wait for ShipSafe to report the outcome. Avoid repeatedly clicking publish while a request is in progress.

A saved draft does not publish anything. If a publish attempt reports an uncertain or partial result, inspect the saved release attempt and GitHub before starting another attempt. ShipSafe uses a saved intent and idempotent recovery to reduce duplicate writes, but you should always verify the actual GitHub release state.

After a successful publish, use the GitHub release link to inspect the published release. You can also find it in **Published history**.

### Find and inspect a published release

1. Open **Published history** from the workspace navigation.
2. The page lists published releases across your connected repositories. Each entry shows the release version and tag, the repository name, the publication date and time, and its **Published** status.
3. Select a release entry to open its saved ShipSafe release details.
4. Choose **View GitHub release** beneath an entry to open that release on GitHub in a separate browser tab.
5. Choose **Refresh history** to request the latest history from ShipSafe. This is useful after publishing a release or when you want to check for a recently completed publication.
6. If more entries are available, use **Load more releases** at the bottom of the list to fetch additional history.

If no releases have been published yet, the page displays **No published releases** and explains that releases appear there after a successful publish. If the history cannot be loaded, use **Try again** or **Refresh history** after checking your connection.

Published history is a view of ShipSafe's saved publication records; the **View GitHub release** link takes you to the corresponding GitHub Release. Refreshing the list does not publish, modify, or delete a release.

## 11. Other workspace pages

- **Dashboard**: workspace entry point and shortcuts to common tasks.
- **Repositories**: search and select a GitHub repository.
- **Release workspace**: analyze commits, check readiness, prepare the version and changelog, and complete the final review.
- **Published history**: browse published release records.
- **Manage history**: manage saved release records where the available actions permit it.
- **Drafts**: return to saved release drafts and continue the review.
- **Archived**: browse archived release records and restore them when available.
- **Contact ShipSafe**: open this guide or visit the GitHub project to report a bug or request an improvement.

## 12. Troubleshooting

### GitHub sign-in was cancelled

**What it means:** The GitHub authorization flow was declined or closed.

**What to do:**

1. Return to the ShipSafe sign-in page.
2. Select **Continue with GitHub** again.
3. Review the requested permissions and approve if you agree.

### Sign-in session expired or could not be verified

**What it means:** The OAuth state could not be validated, often because the flow was interrupted or an old callback was reused.

**What to do:**

1. Close the stale callback page.
2. Start a fresh sign-in from ShipSafe.
3. Allow the redirect back to ShipSafe to complete in the same browser.

### GitHub is temporarily unavailable

**What it means:** ShipSafe could not complete a request to GitHub.

**What to do:**

1. Check GitHub's service status.
2. Wait briefly and retry.
3. If the issue continues, note the time, repository, and action that failed, then report it through the Contact page.

### Your GitHub authorization needs to be renewed

**What it means:** The session exists, but GitHub no longer accepts the stored authorization (for example, it was revoked or expired).

**What to do:**

1. Use **Reconnect GitHub** when shown.
2. Complete the GitHub authorization flow again.
3. Return to the repository and retry the action.

### Repository list is empty or a repository is missing

**What to check:**

1. Confirm you signed in to the intended GitHub account.
2. Confirm the repository is public and visible to that account.
3. Refresh the repository list or sign out and sign in again.
4. Review the OAuth permissions granted to ShipSafe.

The current MVP's OAuth scope is `public_repo`; private repositories are not supported by this configuration.

### Commit analysis fails or takes a long time

**What to do:**

1. Confirm the correct repository is selected.
2. Check GitHub availability and the repository's default branch.
3. Wait for any current analysis request to finish.
4. Retry analysis once.
5. If it continues to fail, record the displayed error and report it through Contact.

Large repositories can take longer because more commit history must be read. Do not repeatedly click Analyze while it is still running.

### Changelog is empty or says “No changes to include”

**What to check:**

1. Confirm the selected repository is the one you expect.
2. Check the latest release tag shown by ShipSafe.
3. Confirm the repository has commits after that tag (or has commit history for its first release).
4. Re-run commit analysis and then review the changelog again.
5. If commits are present but the generated draft remains empty, report the repository's public URL, the latest tag, and the approximate number of commits analyzed.

An empty changelog can be correct when there are no commits since the previous release. Otherwise, it may indicate an analysis or generation problem.

### Readiness check is blocked

**What to do:**

1. Read the exact failed check.
2. If CI failed, open the failing GitHub Actions job and inspect its logs.
3. Fix the underlying code, test, branch, or tag issue.
4. Push the fix and wait for the relevant checks to pass.
5. Return to ShipSafe and select **Re-check readiness**.

Do not bypass a blocking check just to publish.

### Version override is invalid or tag already exists

**What to do:**

1. Check the version format and current latest release.
2. Use a version that follows your project's semantic-versioning policy.
3. Choose **Validate override** again.
4. Confirm the generated tag is available before proceeding.

### Publish request is taking a long time or reports an error

**What to do:**

1. Do not repeatedly click the publish button.
2. Wait for the current request to finish.
3. Check the release attempt status and any displayed error.
4. Open GitHub and verify whether the tag or release was actually created.
5. If the state is uncertain, contact the project maintainers with the attempt identifier and repository. Do not create a second release manually until the first attempt is understood.

### The page does not load or an action keeps failing

**What to do:**

1. Refresh the page once.
2. Check your internet connection and GitHub availability.
3. Sign out and sign in again if the session appears stale.
4. Try the action again once.
5. If it persists, record the page, action, time, exact error text, and browser console/network error if you are comfortable doing so. Never include passwords, OAuth tokens, cookies, or secrets in a bug report.

## 13. Reporting a problem or requesting help

Open the **Contact ShipSafe** page and choose **Contact support on GitHub** to create or review an issue.

A useful report includes:

- What you were trying to do.
- The repository's public URL (if it is safe to share).
- The page and action where the issue occurred.
- The exact error message.
- Approximate time and timezone.
- Whether the issue is repeatable.
- Relevant GitHub Actions run or release-attempt identifier, if available.

Never include access tokens, passwords, session cookies, private keys, or other credentials. Remove private project details before sharing screenshots or logs.

## 14. Demo and service limitations

The public demonstration deployment uses a free Render web-service plan and a separate demo database. Free services may sleep when idle, and the demo is not a production-ready hosted service. Do not rely on it for critical releases or production-grade uptime and recovery guarantees. Use a dedicated test repository when evaluating the application.

## 15. Quick release checklist

Before publishing, confirm every item:

- [ ] I selected the correct public GitHub repository.
- [ ] I reviewed the commit analysis and target commit.
- [ ] I checked CI and release readiness.
- [ ] I resolved all blocking readiness failures.
- [ ] I reviewed the proposed version and release tag.
- [ ] I read and edited the changelog as needed.
- [ ] I reviewed the final safety summary.
- [ ] I explicitly authorize this publication.

**Remember:** ShipSafe helps you prepare a safer release. The final decision to publish remains yours.
