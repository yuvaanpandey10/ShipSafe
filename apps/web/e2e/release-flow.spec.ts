import { expect, test, type Page, type Route } from "@playwright/test";

const repository = {
  githubRepoId: "12345",
  fullName: "octo/shipsafe-demo",
  defaultBranch: "main",
  selected: true,
};

const user = {
  id: "user-1",
  githubId: "github-user-1",
  username: "octo",
  avatarUrl: "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=",
};

const analysis = {
  repository: {
    githubRepoId: repository.githubRepoId,
    fullName: repository.fullName,
    defaultBranch: repository.defaultBranch,
  },
  latestReleaseTag: null,
  latestCommitSha: "a".repeat(40),
  commits: [
    {
      sha: "a".repeat(40),
      message: "feat: add secure release checks",
      authorName: "Octo",
      authoredAt: "2026-12-01T10:00:00.000Z",
      url: "https://github.com/octo/shipsafe-demo/commit/aaaaaaaa",
      header: "feat: add secure release checks",
      compliance: "conventional",
      parseStatus: "valid",
      type: "feat",
      scope: null,
      description: "Add secure release checks",
      isBreaking: false,
      breakingChangeDescriptions: [],
      reason: null,
    },
  ],
  summary: {
    total: 1,
    conventional: 1,
    nonConventional: 0,
    compliancePercent: 100,
    breaking: 0,
  },
  truncated: false,
  totalAvailable: 1,
};

const releaseHistoryItem = {
  id: "release-1",
  githubRepoId: repository.githubRepoId,
  repositoryName: repository.fullName,
  status: "PUBLISHED" as const,
  version: "1.2.3",
  tag: "v1.2.3",
  targetCommitSha: "b".repeat(40),
  createdAt: "2026-12-01T10:00:00.000Z",
  publishedAt: "2026-12-01T10:05:00.000Z",
  archivedAt: null,
  githubReleaseUrl: "https://github.com/octo/shipsafe-demo/releases/tag/v1.2.3",
  failureStage: null,
  failureCode: null,
};

const releaseDetail = {
  id: "release-1",
  githubRepoId: repository.githubRepoId,
  status: "PUBLISHED" as const,
  releaseBranch: "main",
  targetCommitSha: "b".repeat(40),
  version: "1.2.3",
  tag: "v1.2.3",
  changelog: "## Features\n\n- Add secure release checks.",
  readinessSnapshot: { checks: [], summary: { canPublish: true } },
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:05:00.000Z",
  confirmedAt: "2026-12-01T10:02:00.000Z",
  tagCreatedAt: "2026-12-01T10:04:00.000Z",
  publishedAt: "2026-12-01T10:05:00.000Z",
  failureStage: null,
  failureCode: null,
};

interface MockOptions {
  repositoryFailure?: boolean;
  releases?: (typeof releaseHistoryItem)[];
}

async function fulfill(route: Route, body: unknown, status = 200) {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

/**
 * Every API request is intercepted. The browser tests never reach the API
 * server, GitHub, PostgreSQL, or any real publishing endpoint.
 */
async function mockApi(page: Page, options: MockOptions = {}) {
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());

      if (url.pathname === "/api/me") {
        return fulfill(route, user);
      }

      if (url.pathname === "/api/repositories") {
        if (options.repositoryFailure) {
          return fulfill(
            route,
            { error: { code: "upstream_unavailable", message: "Repository service unavailable." } },
            503,
          );
        }

        return fulfill(route, { repositories: [repository] });
      }

      if (url.pathname === "/api/releases" && request.method() === "GET") {
        return fulfill(route, {
          releases: options.releases ?? [],
          hasMore: false,
          nextCursor: null,
        });
      }

      if (url.pathname === "/api/releases/release-1" && request.method() === "GET") {
        return fulfill(route, releaseDetail);
      }

      if (url.pathname === "/api/repositories/select" && request.method() === "POST") {
        return fulfill(route, { ...repository, selected: true });
      }

      if (url.pathname === "/api/commits") {
        return fulfill(route, analysis);
      }

      if (url.pathname === "/api/version-proposal") {
        return fulfill(route, {
          version: "0.2.0",
          tag: "v0.2.0",
          bump: "minor",
          reason: "A new feature was added.",
        });
      }

      if (url.pathname === "/api/changelog") {
        return fulfill(route, {
          markdown: "## Features\n\n- Add secure release checks.",
        });
      }

      return fulfill(
        route,
        { error: { code: "not_found", message: "Unexpected mocked API request." } },
        404,
      );
    },
  );
}

test("serves dashboard and release detail routes on direct requests", async ({ page }) => {
  await mockApi(page, { releases: [releaseHistoryItem] });

  await page.goto("/history");
  await expect(page.getByRole("heading", { level: 1, name: "Published history" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Published history" })).toBeVisible();

  await page.goto("/releases/release-1");
  await expect(page.getByRole("heading", { name: /1\.2\.3/ })).toBeVisible();
  await expect(page.getByText("Saved changelog")).toBeVisible();
});

test("shows the green progress bar during internal route navigation", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");

  const progressSignal = page.evaluate(
    () =>
      new Promise<{ seen: boolean; backgroundColor: string }>((resolve) => {
        const finish = () => {
          const progress = document.querySelector<HTMLElement>(".dashboard-navigation-progress");
          if (!progress) return false;
          resolve({
            seen: true,
            backgroundColor: window.getComputedStyle(progress).backgroundColor,
          });
          observer.disconnect();
          return true;
        };
        const observer = new MutationObserver(() => {
          finish();
        });
        observer.observe(document.documentElement, { childList: true, subtree: true });
        if (!finish()) {
          window.setTimeout(() => {
            observer.disconnect();
            resolve({ seen: false, backgroundColor: "" });
          }, 1500);
        }
      }),
  );

  await page
    .locator('nav[aria-label="Main navigation"]')
    .getByRole("link", { name: "Contact", exact: true })
    .click();

  const signal = await progressSignal;
  expect(signal.seen).toBe(true);
  expect(signal.backgroundColor).toBe("rgb(31, 136, 61)");
  await expect(page.getByRole("heading", { name: "Contact ShipSafe" })).toBeVisible();
  await expect(page.locator(".dashboard-navigation-progress")).toHaveCount(0);
});

test("loads the authenticated dashboard and empty release history", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  await page
    .locator('nav[aria-label="Main navigation"]')
    .getByRole("link", { name: "Repositories", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "Your repositories" })).toBeVisible();
  await expect(page.getByText(repository.fullName).first()).toBeVisible();

  await page.locator('nav[aria-label="Main navigation"]').getByText("More").click();
  await page
    .locator('nav[aria-label="Main navigation"]')
    .getByRole("link", { name: "Published history" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Published history" })).toBeVisible();

  await expect(page.getByRole("heading", { name: "No published releases" })).toBeVisible();
});

test("opens published, manage, drafts, and archived history as separate pages", async ({
  page,
}) => {
  await mockApi(page);
  await page.goto("/");

  await page.locator('nav[aria-label="Main navigation"]').getByText("More").click();
  await page
    .locator('nav[aria-label="Main navigation"]')
    .getByRole("link", { name: "Published history" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Published history" })).toBeVisible();

  await page.locator('nav[aria-label="Main navigation"]').getByText("More").click();
  await page
    .locator('nav[aria-label="Main navigation"]')
    .getByRole("link", { name: "Manage history" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Manage history" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Manage saved history" })).toBeVisible();

  await page.locator('nav[aria-label="Main navigation"]').getByText("More").click();
  await page
    .locator('nav[aria-label="Main navigation"]')
    .getByRole("link", { name: "Drafts" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Drafts" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No saved drafts" })).toBeVisible();

  await page.locator('nav[aria-label="Main navigation"]').getByText("More").click();
  await page
    .locator('nav[aria-label="Main navigation"]')
    .getByRole("link", { name: "Archived" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Archived" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No archived releases" })).toBeVisible();

  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Drafts" })).toBeVisible();
});

test("announces repository loading failure without exposing internal details", async ({ page }) => {
  await mockApi(page, { repositoryFailure: true });
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.getByRole("link", { name: "Repositories", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Repository service unavailable.");
  await expect(page.getByRole("heading", { name: "Your repositories" })).toBeVisible();
});

test("analyzes the selected repository and displays a version proposal", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");

  await page.getByRole("link", { name: "Repositories", exact: true }).click();
  await page.getByRole("button", { name: "Select repository" }).click();
  await page.getByRole("button", { name: "Analyze commits" }).click();

  await expect(page.getByRole("link", { name: "feat: add secure release checks" })).toBeVisible();

  await expect(page.getByText("Suggested version")).toBeVisible();
  await expect(page.getByText("0.2.0", { exact: true })).toBeVisible();
});

test("opens saved release details with keyboard interaction", async ({ page }) => {
  await mockApi(page, { releases: [releaseHistoryItem] });
  await page.goto("/");

  await page.locator('nav[aria-label="Main navigation"]').getByText("More").click();
  await page
    .locator('nav[aria-label="Main navigation"]')
    .getByRole("link", { name: "Published history" })
    .click();
  const savedRelease = page.getByRole("link", { name: /1\.2\.3/ });
  await expect(savedRelease).toBeVisible();

  await savedRelease.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp("releases/release-1$"));

  await expect(page.getByRole("heading", { name: /1\.2\.3/ })).toBeVisible();

  await expect(page.getByText("Saved changelog")).toBeVisible();
  await expect(page.getByText(/Add secure release checks/).last()).toBeVisible();
  await expect(page.getByText("Readiness snapshot")).toBeVisible();
});

test("closes the More menu when clicking outside it", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");

  const menu = page.locator("nav details[data-more-menu]");
  await page.locator('nav[aria-label="Main navigation"]').getByText("More").click();
  await expect(menu).toHaveAttribute("open", "");
  await page
    .locator('nav[aria-label="Main navigation"]')
    .getByRole("link", { name: "Home", exact: true })
    .click();
  await expect(menu).not.toHaveAttribute("open", "");
});
