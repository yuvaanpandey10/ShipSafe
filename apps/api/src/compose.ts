import type { Express } from "express";
import { createApp } from "./app.js";
import type { Config } from "./config/env.js";
import { createPrismaClient } from "./data/prisma-client.js";
import { createSessionRepository } from "./data/session-repository.js";
import { createUserRepository } from "./data/user-repository.js";
import { createGitHubOAuthClient } from "./integrations/github/oauth-client.js";
import { TokenCipher } from "./security/token-cipher.js";
import { createAuthService } from "./services/auth-service.js";
import { createSessionService } from "./services/session-service.js";

/** The one place where the real pieces are wired together. */
export function composeApp(config: Config): Express {
  const prisma = createPrismaClient(config.databaseUrl);
  const sessionService = createSessionService({ sessions: createSessionRepository(prisma) });
  const authService = createAuthService({
    oauth: createGitHubOAuthClient({
      clientId: config.github.clientId,
      clientSecret: config.github.clientSecret,
      callbackUrl: config.github.callbackUrl,
    }),
    cipher: new TokenCipher(config.tokenEncryptionKey),
    users: createUserRepository(prisma),
    sessions: sessionService,
  });
  return createApp({
    authService,
    sessionService,
    webBaseUrl: config.webBaseUrl,
    // Plain http://localhost cannot carry Secure cookies in every browser, so only production is Secure.
    secureCookies: config.nodeEnv === "production",
  });
}
