import type { Server } from "node:http";
import { DEFAULT_SHUTDOWN_TIMEOUT_MS } from "./drain-controller.js";

export interface ShutdownRuntime {
  beginDrain(): void;
  waitForDrain(): Promise<void>;
  stopBackgroundWork(): Promise<void>;
  closeResources(): Promise<void>;
}

export interface ShutdownLogger {
  info(message: string): void;
  error(message: string): void;
}

export interface ShutdownOptions {
  readonly timeoutMs?: number;
  readonly logger?: ShutdownLogger;
  readonly setExitCode?: (code: number) => void;
}

export function createShutdownHandler(
  server: Server,
  runtime: ShutdownRuntime,
  options: ShutdownOptions = {},
): (signal: NodeJS.Signals) => Promise<void> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS;
  const logger = options.logger ?? console;
  const setExitCode =
    options.setExitCode ??
    ((code: number) => {
      process.exitCode = code;
    });
  let shutdownPromise: Promise<void> | undefined;

  return (signal: NodeJS.Signals): Promise<void> => {
    if (shutdownPromise) return shutdownPromise;

    shutdownPromise = (async () => {
      logger.info(`API shutdown started (${signal}).`);
      runtime.beginDrain();

      const serverClosed = new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
      server.closeIdleConnections();

      let timeout: NodeJS.Timeout | undefined;
      let resourcesCloseAttempted = false;
      const deadline = new Promise<"timeout">((resolve) => {
        timeout = setTimeout(() => resolve("timeout"), timeoutMs);
      });

      try {
        const drained = Promise.all([
          serverClosed,
          runtime.waitForDrain(),
          runtime.stopBackgroundWork(),
        ]);
        const result = await Promise.race([drained.then(() => "drained" as const), deadline]);
        if (timeout) clearTimeout(timeout);

        if (result === "timeout") {
          logger.error("API shutdown deadline exceeded; terminating remaining connections.");
          server.closeAllConnections();
          setExitCode(1);
        }

        resourcesCloseAttempted = true;
        await runtime.closeResources();
        logger.info(
          result === "drained"
            ? "API shutdown completed."
            : "API shutdown cleanup completed after timeout.",
        );
      } catch (error) {
        if (timeout) clearTimeout(timeout);
        logger.error(
          `API shutdown failed: ${error instanceof Error ? error.name : "UnknownError"}`,
        );
        server.closeAllConnections();
        setExitCode(1);
        if (!resourcesCloseAttempted) {
          resourcesCloseAttempted = true;
          try {
            await runtime.closeResources();
          } catch (cleanupError) {
            logger.error(
              `API resource cleanup failed: ${cleanupError instanceof Error ? cleanupError.name : "UnknownError"}`,
            );
          }
        }
      }
    })();

    return shutdownPromise;
  };
}
