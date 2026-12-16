import { describe, expect, it, vi } from "vitest";
import {
  createSessionPurgeScheduler,
  SESSION_PURGE_INTERVAL_MS,
  type SessionPurgeTimer,
} from "./session-purge-scheduler.js";

function createFakeTimer() {
  let callback: (() => void) | undefined;
  const cancel = vi.fn(() => {
    callback = undefined;
  });
  const timer: SessionPurgeTimer = {
    every(nextCallback, intervalMs) {
      expect(intervalMs).toBe(SESSION_PURGE_INTERVAL_MS);
      callback = nextCallback;
      return cancel;
    },
  };

  return {
    timer,
    cancel,
    tick() {
      callback?.();
    },
  };
}

describe("session purge scheduler", () => {
  it("purges on startup and then on the hourly schedule, logging only the deleted count", async () => {
    const purgeExpired = vi.fn<() => Promise<number>>().mockResolvedValue(3);
    const logDeletedCount = vi.fn();
    const fakeTimer = createFakeTimer();
    const scheduler = createSessionPurgeScheduler({
      sessions: { purgeExpired },
      timer: fakeTimer.timer,
      logDeletedCount,
    });

    scheduler.start();
    await Promise.resolve();
    expect(purgeExpired).toHaveBeenCalledTimes(1);
    expect(logDeletedCount).toHaveBeenCalledExactlyOnceWith(3);

    fakeTimer.tick();
    await Promise.resolve();
    expect(purgeExpired).toHaveBeenCalledTimes(2);
    expect(logDeletedCount).toHaveBeenNthCalledWith(2, 3);

    scheduler.stop();
    expect(fakeTimer.cancel).toHaveBeenCalledOnce();
  });

  it("does not run overlapping purges", async () => {
    let resolvePurge!: (count: number) => void;
    const purgeExpired = vi.fn(
      () =>
        new Promise<number>((resolve) => {
          resolvePurge = resolve;
        }),
    );
    const fakeTimer = createFakeTimer();
    const scheduler = createSessionPurgeScheduler({
      sessions: { purgeExpired },
      timer: fakeTimer.timer,
      logDeletedCount: vi.fn(),
    });

    scheduler.start();
    fakeTimer.tick();
    expect(purgeExpired).toHaveBeenCalledOnce();

    resolvePurge(1);
    await Promise.resolve();
    expect(purgeExpired).toHaveBeenCalledOnce();
    scheduler.stop();
  });

  it("logs a generic error and continues scheduling when a purge fails", async () => {
    const purgeExpired = vi
      .fn<() => Promise<number>>()
      .mockRejectedValue(new Error("database detail"));
    const logError = vi.fn();
    const fakeTimer = createFakeTimer();
    const scheduler = createSessionPurgeScheduler({
      sessions: { purgeExpired },
      timer: fakeTimer.timer,
      logError,
      logDeletedCount: vi.fn(),
    });

    scheduler.start();
    await Promise.resolve();
    expect(logError).toHaveBeenCalledOnce();

    fakeTimer.tick();
    await Promise.resolve();
    expect(purgeExpired).toHaveBeenCalledTimes(2);
    expect(logError).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });

  it("stops future purges and waits for a purge already in progress", async () => {
    let resolvePurge!: (count: number) => void;
    const purgeExpired = vi.fn(
      () =>
        new Promise<number>((resolve) => {
          resolvePurge = resolve;
        }),
    );
    const fakeTimer = createFakeTimer();
    const scheduler = createSessionPurgeScheduler({
      sessions: { purgeExpired },
      timer: fakeTimer.timer,
      logDeletedCount: vi.fn(),
    });

    scheduler.start();
    scheduler.stop();
    let settled = false;
    const idle = scheduler.waitForIdle().then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    resolvePurge(0);
    await idle;
    fakeTimer.tick();
    expect(purgeExpired).toHaveBeenCalledOnce();
    expect(settled).toBe(true);
  });
});
