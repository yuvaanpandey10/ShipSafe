import type { NextFunction, Request, Response } from "express";

export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 30_000;

export interface DrainController {
  readonly isDraining: () => boolean;
  readonly middleware: (req: Request, res: Response, next: NextFunction) => void;
  readonly beginDrain: () => void;
  readonly trackOperation: <T>(operation: () => Promise<T>) => Promise<T>;
  readonly waitForIdle: () => Promise<void>;
}

export function createDrainController(): DrainController {
  let draining = false;
  let activeRequests = 0;
  let activeOperations = 0;
  const idleWaiters = new Set<() => void>();

  const notifyIfIdle = (): void => {
    if (activeRequests !== 0 || activeOperations !== 0) return;
    for (const resolve of idleWaiters) resolve();
    idleWaiters.clear();
  };

  const middleware = (req: Request, res: Response, next: NextFunction): void => {
    if (draining && req.path === "/health") {
      res.set("Connection", "close");
      next();
      return;
    }

    if (draining) {
      res.set("Connection", "close");
      res.set("Retry-After", "5");
      res.status(503).json({
        error: {
          code: "server_draining",
          message: "The server is restarting. Retry shortly.",
        },
      });
      return;
    }

    activeRequests += 1;
    let released = false;
    const release = (): void => {
      if (released) return;
      released = true;
      activeRequests -= 1;
      notifyIfIdle();
    };
    res.once("finish", release);
    res.once("close", release);
    next();
  };

  return {
    isDraining: () => draining,
    middleware,
    beginDrain(): void {
      draining = true;
    },
    async trackOperation<T>(operation: () => Promise<T>): Promise<T> {
      activeOperations += 1;
      try {
        return await operation();
      } finally {
        activeOperations -= 1;
        notifyIfIdle();
      }
    },
    waitForIdle(): Promise<void> {
      if (activeRequests === 0 && activeOperations === 0) return Promise.resolve();
      return new Promise((resolve) => idleWaiters.add(resolve));
    },
  };
}
