import { fileURLToPath } from "node:url";
import type { Express } from "express";
import { createApp } from "./app.js";
import type { Config } from "./config/env.js";
import { createDrainController } from "./lifecycle/drain-controller.js";
import { createPrismaClient } from "./data/prisma-client.js";
import { createSelectionRepository } from "./data/selection-repository.js";
import { createReleaseRepository } from "./data/release-repository.js";
import { createSessionRepository } from "./data/session-repository.js";
import { createTokenRepository } from "./data/token-repository.js";
import { createUserRepository } from "./data/user-repository.js";
import {
  createGitHubClient,
  invalidateGitHubReadCache,
} from "./integrations/github/github-client.js";
import { createGitHubOAuthClient } from "./integrations/github/oauth-client.js";
import { TokenCipher } from "./security/token-cipher.js";
import { createAuthService } from "./services/auth-service.js";
import { createCommitHistoryService } from "./services/commit-history-service.js";
import { createReadinessService } from "./services/readiness-service.js";
import { createRepositoryService } from "./services/repository-service.js";
import { createReleaseService } from "./services/release-service.js";
import { createPublishReleaseService } from "./services/publish-release-service.js";
import { createSessionPurgeScheduler } from "./services/session-purge-scheduler.js";
import { createSessionService } from "./services/session-service.js";

export interface ApiRuntime {
  readonly app: Express;
  beginDrain(): void;
  waitForDrain(): Promise<void>;
  stopBackgroundWork(): Promise<void>;
  closeResources(): Promise<void>;
}

/** The one place where the real pieces are wired together. */
export function composeRuntime(config: Config): ApiRuntime {
  const prisma = createPrismaClient(config.databaseUrl);
  const drainController = createDrainController();
  const sessionService = createSessionService({
    sessions: createSessionRepository(prisma),
  });
  const sessionPurgeScheduler = createSessionPurgeScheduler({
    sessions: sessionService,
  });
  const cipher = new TokenCipher(config.tokenEncryption);
  const tokens = createTokenRepository(prisma);
  const selections = createSelectionRepository(prisma);

  const authService = createAuthService({
    oauth: createGitHubOAuthClient({
      clientId: config.github.clientId,
      clientSecret: config.github.clientSecret,
      callbackUrl: config.github.callbackUrl,
    }),
    cipher,
    users: createUserRepository(prisma),
    sessions: sessionService,
  });

  const githubFor = (accessToken: string) => createGitHubClient({ accessToken });

  const repositoryService = createRepositoryService({
    tokens,
    selections,
    cipher,
    githubFor,
  });

  const releaseRepository = createReleaseRepository(prisma);
  const releaseService = createReleaseService({
    releases: releaseRepository,
  });

  const commitHistoryService = createCommitHistoryService({
    tokens,
    selections,
    cipher,
    githubFor,
  });

  const readinessService = createReadinessService({
    tokens,
    selections,
    cipher,
    githubFor,
    invalidateGitHubCache: invalidateGitHubReadCache,
  });

  const publishReleaseService = createPublishReleaseService({
    releases: releaseService,
    readiness: readinessService,
    tokens,
    selections,
    cipher,
    githubFor,
  });

  const app = createApp({
    authService,
    sessionService,
    repositoryService,
    readinessService,
    commitHistoryService,
    releaseService,
    publishReleaseService,
    webBaseUrl: config.webBaseUrl,
    trustProxyHops: config.trustProxyHops,
    // Plain http://localhost cannot carry Secure cookies in every browser, so only production is Secure.
    secureCookies: config.nodeEnv === "production",
    // server.js is emitted to apps/api/dist; this resolves to apps/web/dist.
    webDistPath:
      config.nodeEnv === "production"
        ? fileURLToPath(new URL("../../web/dist/", import.meta.url))
        : undefined,
    drainController,
    databaseReadinessCheck: async () => {
      await prisma.$queryRaw`SELECT 1`;
    },
  });

  sessionPurgeScheduler.start();
  let backgroundStopped = false;
  let resourcesClosed = false;

  return {
    app,
    beginDrain(): void {
      drainController.beginDrain();
    },
    waitForDrain(): Promise<void> {
      return drainController.waitForIdle();
    },
    async stopBackgroundWork(): Promise<void> {
      if (backgroundStopped) return;
      backgroundStopped = true;
      sessionPurgeScheduler.stop();
      await sessionPurgeScheduler.waitForIdle();
    },
    async closeResources(): Promise<void> {
      if (resourcesClosed) return;
      resourcesClosed = true;
      await prisma.$disconnect();
    },
  };
}

/** @deprecated Use composeRuntime so the caller can close owned resources. */
export function composeApp(config: Config): Express {
  return composeRuntime(config).app;
}
