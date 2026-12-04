import { REST, Routes } from "discord.js";
import { parseDiscordConfig, readEnvironment } from "./config.js";
import { managementCommands } from "./management/commands.js";
import { commands } from "./discord/routes.js";
import { createLogger, errorDetails } from "./logger.js";

const logger = createLogger();
try {
  let config;
  try {
    config = parseDiscordConfig(readEnvironment());
  } catch (error) {
    logger.fatal(
      { configuration: (error as Error).message },
      "Invalid configuration",
    );
    process.exitCode = 1;
  }
  if (config) {
    const rest = new REST({ version: "10", timeout: 10000 }).setToken(
      config.DISCORD_TOKEN,
    );
    const route = Routes.applicationGuildCommands(
      config.DISCORD_APPLICATION_ID,
      config.DISCORD_TEST_GUILD_ID,
    );
    // Discord upserts by command name. Keep unrelated commands on the test application intact.
    for (const command of [
      ...commands.map((item) => item.definition),
      ...managementCommands,
    ]) {
      await rest.post(route, { body: command.toJSON() });
      logger.info(
        {
          guildId: config.DISCORD_TEST_GUILD_ID,
          command: command.name,
        },
        "Guild command registered",
      );
    }
  }
} catch (error) {
  logger.fatal(errorDetails(error), "Guild command registration failed");
  process.exitCode = 1;
}
