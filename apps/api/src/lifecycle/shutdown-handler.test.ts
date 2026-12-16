import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createShutdownHandler,
  type ShutdownLogger,
  type ShutdownRuntime,
} from "./shutdown-handler.js";

function createServerDouble() {
  const server = {
    close: vi.fn((callback?: (error?: Error) => void) => {
      callback?.();
      return server;
    }),
    closeIdleConnections: vi.fn(),
    closeAllConnections: vi.fn(),
  };
  return server as unknown as Server & typeof server;
}

function createRuntime(overrides: Partial<ShutdownRuntime> = {}) {
  return {
    beginDrain: vi.fn(),
    waitForDrain: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    stopBackgroundWork: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    closeResources: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    ...overrides,
  } satisfies ShutdownRuntime;
}

function createLogger(): ShutdownLogger {
  return { info: vi.fn(), error: vi.fn() };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("graceful shutdown handler", () => {
  it("stops accepting requests, drains work, and closes resources", async () => {
    const server = createServerDouble();
    const runtime = createRuntime();
    const logger = createLogger();
    const setExitCode = vi.fn();
    const shutdown = createShutdownHandler(server, runtime, { logger, setExitCode });

    await shutdown("SIGTERM");

    expect(runtime.beginDrain).toHaveBeenCalledOnce();
    expect(server.close).toHaveBeenCalledOnce();
    expect(server.closeIdleConnections).toHaveBeenCalledOnce();
    expect(runtime.waitForDrain).toHaveBeenCalledOnce();
    expect(runtime.stopBackgroundWork).toHaveBeenCalledOnce();
    expect(runtime.closeResources).toHaveBeenCalledOnce();
    expect(server.closeAllConnections).not.toHaveBeenCalled();
    expect(setExitCode).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenLastCalledWith("API shutdown completed.");
  });

  it("stops accepting new TCP connections when shutdown begins", async () => {
    const server = createServer((_request, response) => {
      response.end("ok");
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("Expected a TCP server address.");
    }

    const shutdown = createShutdownHandler(server, createRuntime());
    await shutdown("SIGTERM");

    await expect(fetch(`http://127.0.0.1:${address.port}`)).rejects.toThrow();
  });

  it("waits for in-flight work before disconnecting resources", async () => {
    let finishDrain!: () => void;
    const runtime = createRuntime({
      waitForDrain: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finishDrain = resolve;
          }),
      ),
    });
    const shutdown = createShutdownHandler(createServerDouble(), runtime);

    let completed = false;
    const pending = shutdown("SIGTERM").then(() => {
      completed = true;
    });
    await Promise.resolve();
    expect(runtime.closeResources).not.toHaveBeenCalled();
    expect(completed).toBe(false);

    finishDrain();
    await pending;
    expect(runtime.closeResources).toHaveBeenCalledOnce();
    expect(completed).toBe(true);
  });

  it("uses one shutdown sequence when termination signals repeat", async () => {
    const server = createServerDouble();
    const runtime = createRuntime();
    const shutdown = createShutdownHandler(server, runtime);

    const first = shutdown("SIGTERM");
    const second = shutdown("SIGINT");
    expect(second).toBe(first);
    await first;

    expect(runtime.beginDrain).toHaveBeenCalledOnce();
    expect(server.close).toHaveBeenCalledOnce();
    expect(runtime.closeResources).toHaveBeenCalledOnce();
  });

  it("forces remaining connections closed and exits non-zero at the deadline", async () => {
    vi.useFakeTimers();
    let finishDrain!: () => void;
    const server = createServerDouble();
    const runtime = createRuntime({
      waitForDrain: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finishDrain = resolve;
          }),
      ),
    });
    const logger = createLogger();
    const setExitCode = vi.fn();
    const shutdown = createShutdownHandler(server, runtime, {
      timeoutMs: 250,
      logger,
      setExitCode,
    });

    const pending = shutdown("SIGTERM");
    await vi.advanceTimersByTimeAsync(250);
    await pending;

    expect(server.closeAllConnections).toHaveBeenCalledOnce();
    expect(runtime.closeResources).toHaveBeenCalledOnce();
    expect(setExitCode).toHaveBeenCalledExactlyOnceWith(1);
    expect(logger.error).toHaveBeenCalledWith(
      "API shutdown deadline exceeded; terminating remaining connections.",
    );
    finishDrain();
  });

  it("attempts resource cleanup once and reports only the error class", async () => {
    const server = createServerDouble();
    const runtime = createRuntime({
      closeResources: vi
        .fn<() => Promise<void>>()
        .mockRejectedValue(new TypeError("secret detail")),
    });
    const errorLog = vi.fn();
    const logger: ShutdownLogger = { info: vi.fn(), error: errorLog };
    const setExitCode = vi.fn();
    const shutdown = createShutdownHandler(server, runtime, { logger, setExitCode });

    await shutdown("SIGTERM");

    expect(runtime.closeResources).toHaveBeenCalledOnce();
    expect(server.closeAllConnections).toHaveBeenCalledOnce();
    expect(setExitCode).toHaveBeenCalledExactlyOnceWith(1);
    expect(errorLog).toHaveBeenCalledWith("API shutdown failed: TypeError");
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain("secret detail");
  });
});
