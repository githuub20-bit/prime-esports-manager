import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { parseDatabaseUrl, readEnvironment } from "../config.js";
import { createLogger, errorDetails } from "../logger.js";
import { createPool } from "./pool.js";

const logger = createLogger();
let uri: string | undefined;
try {
  uri = parseDatabaseUrl(readEnvironment());
} catch (error) {
  logger.fatal(
    { configuration: (error as Error).message },
    "Invalid configuration",
  );
  process.exitCode = 1;
}

if (uri) {
  const pool = createPool(uri);
  pool.on("error", (error) =>
    logger.error(errorDetails(error), "PostgreSQL pool error"),
  );
  try {
    await migrate(drizzle(pool), {
      migrationsFolder: fileURLToPath(
        new URL("../../drizzle", import.meta.url),
      ),
    });
    logger.info("PostgreSQL migrations applied");
  } catch (error) {
    logger.fatal(errorDetails(error), "PostgreSQL migration failed");
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
