// Applies every migration and prepares the checkpoint tables. Run it before a new version starts.
import "dotenv/config";

import { migrateDatabase } from "../server/db/migrate";
import { createLogger } from "../server/observability/logger";

const log = createLogger("karera-migrate");
migrateDatabase().then(() => log.info("database_ready"), (error: unknown) => {
  log.error("migration_failed", { error });
  process.exitCode = 1;
});
