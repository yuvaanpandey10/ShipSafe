import type { SessionService } from "./session-service.js";

export const SESSION_PURGE_INTERVAL_MS = 60 * 60 * 1000;

export interface SessionPurgeTimer {
  every(callback: () => void, intervalMs: number): () => void;
}

export interface SessionPurgeSchedulerDeps {
  readonly sessions: Pick<SessionService, "purgeExpired">;
  readonly timer?: SessionPurgeTimer;
  readonly logDeletedCount?: (count: number) => void;
  readonly logError?: () => void;
}

const systemTimer: SessionPurgeTimer = {
  every(callback, intervalMs) {
    const handle = setInterval(callback, intervalMs);
    handle.unref();
    return () => clearInterval(handle);
  },
};

export function createSessionPurgeScheduler(deps: SessionPurgeSchedulerDeps) {
  const timer = deps.timer ?? systemTimer;
  const logDeletedCount =
    deps.logDeletedCount ?? ((count: number) => console.info(`Expired sessions purged: ${count}`));
  const logError = deps.logError ?? (() => console.error("Expired session purge failed."));

  let cancelInterval: (() => void) | undefined;
  let isRunning = false;
  const idleWaiters = new Set<() => void>();

  async function purge(): Promise<void> {
    if (isRunning) {
      return;
    }

    isRunning = true;
    try {
      const deletedCount = await deps.sessions.purgeExpired();
      logDeletedCount(deletedCount);
    } catch {
      logError();
    } finally {
      isRunning = false;
      for (const resolve of idleWaiters) resolve();
      idleWaiters.clear();
    }
  }

  return {
    start(): void {
      if (cancelInterval !== undefined) {
        return;
      }

      void purge();
      cancelInterval = timer.every(() => void purge(), SESSION_PURGE_INTERVAL_MS);
    },

    stop(): void {
      cancelInterval?.();
      cancelInterval = undefined;
    },

    waitForIdle(): Promise<void> {
      if (!isRunning) return Promise.resolve();
      return new Promise((resolve) => idleWaiters.add(resolve));
    },
  };
}
