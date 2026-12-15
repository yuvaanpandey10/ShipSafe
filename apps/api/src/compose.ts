import type { Express } from "express";
import { createApp } from "./app.js";
import type { Config } from "./config/env.js";
import { createPrismaClient } from "./data/prisma-client.js";
import { createSelectionRepository } from "./data/selection-repository.js";
import { createSessionRepository } from "./data/session-repository.js";
import { createTokenRepository } from "./data/token-repository.js";
import { createUserRepository } from "./data/user-repository.js";
import { createGitHubClient } from "./integrations/github/github-client.js";
import { createGitHubOAuthClient } from "./integrations/github/oauth-client.js";
import { TokenCipher } from "./security/token-cipher.js";
import { createAuthService } from "./services/auth-service.js";
import { createRepositoryService } from "./services/repository-service.js";
import { createSessionPurgeScheduler } from "./services/session-purge-scheduler.js";
import { createSessionService } from "./services/session-service.js";

/** The one place where the real pieces are wired together. */
export function composeApp(config: Config): Express {
  const prisma = createPrismaClient(config.databaseUrl);
  const sessionService = createSessionService({ sessions: createSessionRepository(prisma) });
  const sessionPurgeScheduler = createSessionPurgeScheduler({ sessions: sessionService });
  const cipher = new TokenCipher(config.tokenEncryptionKey);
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
  const repositoryService = createRepositoryService({
    tokens: createTokenRepository(prisma),
    selections: createSelectionRepository(prisma),
    cipher,
    githubFor: (accessToken) => createGitHubClient({ accessToken }),
  });
  const app = createApp({
    authService,
    sessionService,
    repositoryService,
    webBaseUrl: config.webBaseUrl,
    trustProxyHops: config.trustProxyHops,
    // Plain http://localhost cannot carry Secure cookies in every browser, so only production is Secure.
    secureCookies: config.nodeEnv === "production",
  });
  sessionPurgeScheduler.start();
  return app;
}
