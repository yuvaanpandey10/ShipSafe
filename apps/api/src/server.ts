import { config as loadDotenv } from "dotenv";
import { composeApp } from "./compose.js";
import { ConfigError, loadConfig } from "./config/env.js";

loadDotenv({ quiet: true });

try {
  const config = loadConfig();
  composeApp(config).listen(config.port, () => {
    console.log(`ShipSafe API listening on http://localhost:${config.port}`);
  });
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
