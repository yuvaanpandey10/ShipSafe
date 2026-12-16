import { createServer } from "node:http";
import { config as loadDotenv } from "dotenv";
import { composeRuntime } from "./compose.js";
import { ConfigError, loadConfig } from "./config/env.js";
import { DEFAULT_SHUTDOWN_TIMEOUT_MS } from "./lifecycle/drain-controller.js";

loadDotenv({ quiet: true });

try {
  const config = loadConfig();
  const runtime = composeRuntime(config);
  const server = createServer(runtime.app);

  server.listen(config.port, () => {
    console.log(`ShipSafe API listening on http://localhost:${config.port}`);
  });

  let shutdownPromise: Promise<void> | undefined;

  const shutdown = (signal: NodeJS.Signals): Promise<void> => {
    if (shutdownPromise) return shutdownPromise;

    shutdownPromise = (async () => {
      console.info(`API shutdown started (${signal}).`);
      runtime.beginDrain();

      const serverClosed = new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
      server.closeIdleConnections();

      let timeout: NodeJS.Timeout | undefined;
      const deadline = new Promise<"timeout">((resolve) => {
        timeout = setTimeout(() => resolve("timeout"), DEFAULT_SHUTDOWN_TIMEOUT_MS);
      });

      try {
        const drained = Promise.all([serverClosed, runtime.waitForDrain(), runtime.stopBackgroundWork()]);
        const result = await Promise.race([drained.then(() => "drained" as const), deadline]);
        if (timeout) clearTimeout(timeout);

        if (result === "timeout") {
          console.error("API shutdown deadline exceeded; terminating remaining connections.");
          server.closeAllConnections();
          process.exitCode = 1;
        }

        await runtime.closeResources();
        console.info(result === "drained" ? "API shutdown completed." : "API shutdown cleanup completed after timeout.");
      } catch (error) {
        if (timeout) clearTimeout(timeout);
        console.error("API shutdown failed:", error instanceof Error ? error.name : "UnknownError");
        server.closeAllConnections();
        process.exitCode = 1;
        try {
          await runtime.closeResources();
        } catch (cleanupError) {
          console.error(
            "API resource cleanup failed:",
            cleanupError instanceof Error ? cleanupError.name : "UnknownError",
          );
        }
      }
    })();

    return shutdownPromise;
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(
      "Invalid configuration. Fix these environment variables (values are never printed):",
    );
    for (const problem of error.problems) {
      console.error(`  - ${problem.name}: ${problem.message}`);
    }
    process.exit(1);
  }
  throw error;
}
