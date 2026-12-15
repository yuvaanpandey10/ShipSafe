import express, { type Express } from "express";
import { createAuthRouter } from "./routes/auth-routes.js";
import type { AuthService } from "./services/auth-service.js";
import type { SessionService } from "./services/session-service.js";

export interface AppDeps {
  readonly authService: AuthService;
  readonly sessionService: SessionService;
  readonly webBaseUrl: string;
  readonly secureCookies: boolean;
}

export function createApp(deps: AppDeps): Express {
  const app = express();

  app.disable("x-powered-by");
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.use("/auth", createAuthRouter(deps));

  return app;
}
