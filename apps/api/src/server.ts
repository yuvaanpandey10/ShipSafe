import { createServer } from "node:http";
import { config as loadDotenv } from "dotenv";
import { composeRuntime } from "./compose.js";
import { ConfigError, loadConfig } from "./config/env.js";
import { createShutdownHandler } from "./lifecycle/shutdown-handler.js";

loadDotenv({ quiet: true });

try {
  const config = loadConfig();
  const runtime = composeRuntime(config);
  const server = createServer(runtime.app);

  server.listen(config.port, () => {
    console.log(`ShipSafe API listening on http://localhost:${config.port}`);
  });

  const shutdown = createShutdownHandler(server, runtime);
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
