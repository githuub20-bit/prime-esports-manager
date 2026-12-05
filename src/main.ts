import { createServer } from "node:http";
import {
  Client,
  Events,
  GatewayIntentBits,
  Partials,
  type Guild,
} from "discord.js";
import { parseConfig, readEnvironment } from "./config.js";
import { createInteractionRouter } from "./discord/router.js";
import { createHealthApp } from "./health.js";
import { createLogger, errorDetails } from "./logger.js";
import { createLogging } from "./logging/service.js";
import { registerGatewayLogs, type LogEvent } from "./logging/events.js";
import { createEntrance } from "./verification/entrance.js";
import {
  createDiscordOAuth,
  discordCallbackPath,
} from "./verification/discord-oauth.js";
import { createManagerPanel } from "./panel/service.js";
import { createAudit } from "./management/audit.js";
import { createManagement } from "./management/service.js";
import { createStorage } from "./storage.js";
import { createAutoModeration } from "./automod/service.js";
import { createRegistration } from "./verification/registration.js";
import {
  createRegistrationHttp,
  registrationBody,
  registrationPath,
} from "./verification/registration-http.js";

async function main() {
  let config;
  try {
    config = parseConfig(readEnvironment());
  } catch (error) {
    createLogger().fatal(
      { configuration: (error as Error).message },
      "Invalid configuration",
    );
    process.exitCode = 1;
    return;
  }

  const {
    DISCORD_TEST_GUILD_ID: guildId,
    DISCORD_APPLICATION_ID: applicationId,
  } = config;
  const logger = createLogger(config.LOG_LEVEL);
  if (config.PLAYER_DM_ACTIONS.length === 0)
    logger.warn(
      "Player DMs are disabled because PLAYER_DM_ACTIONS is empty or unset",
    );
  if (!config.DISCORD_OAUTH_REDIRECT_URI)
    logger.warn(
      "Discord OAuth2 is disabled because DISCORD_OAUTH_REDIRECT_URI is unset",
    );
  const storage = createStorage(config.DATABASE_URL, (error) =>
    logger.error(errorDetails(error), "PostgreSQL connection error"),
  );
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildModeration,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildMessages,
      ...(config.ENABLE_MESSAGE_CONTENT
        ? [GatewayIntentBits.MessageContent]
        : []),
      ...(config.ENABLE_MEMBER_EVENTS ? [GatewayIntentBits.GuildMembers] : []),
    ],
    partials: [
      Partials.Message,
      Partials.Channel,
      Partials.GuildMember,
      Partials.User,
    ],
    allowedMentions: { parse: [], repliedUser: false },
  });
  const notificationOptions = {
    actions: config.PLAYER_DM_ACTIONS,
    defaultLanguage: config.PLAYER_DM_LANGUAGE,
    getLanguage: storage.getLanguage,
    ...(config.PLAYER_DM_APPEAL_URL
      ? { appealUrl: config.PLAYER_DM_APPEAL_URL }
      : {}),
  };
  const management = createManagement(
    storage.management,
    logger,
    notificationOptions,
  );
  const automatic = createAutoModeration(
    storage.management,
    guildId,
    config.ENABLE_MESSAGE_CONTENT,
    logger,
    notificationOptions,
  );
  const auditDelivery = createAudit(storage.management, logger);
  const logging = createLogging(storage.management, logger);
  const discordOAuth = config.DISCORD_OAUTH_REDIRECT_URI
    ? createDiscordOAuth(
        applicationId,
        guildId,
        config.DISCORD_OAUTH_REDIRECT_URI,
      )
    : undefined;
  const registration = config.ENABLE_SELF_SERVICE_VERIFICATION
    ? createRegistration(
        storage.management,
        guildId,
        (id) => entrance.get(id),
        storage.getLanguage,
        () => logger.warn("Verification player notification not delivered"),
      )
    : undefined;
  const registrationHttp =
    registration &&
    config.DISCORD_OAUTH_REDIRECT_URI &&
    config.VERIFICATION_SESSION_SECRET
      ? createRegistrationHttp({
          clientId: applicationId,
          guildId,
          redirectUri: config.DISCORD_OAUTH_REDIRECT_URI,
          secret: config.VERIFICATION_SESSION_SECRET,
          service: registration,
          getGuild: () =>
            started && !stopping && storage.isReady()
              ? client.guilds.cache.get(guildId)
              : undefined,
          getLanguage: (id) => storage.getLanguage(guildId, id),
        })
      : undefined;
  const entrance: ReturnType<typeof createEntrance> = createEntrance(
    storage.management,
    logging,
    logger,
    config.ENABLE_TEST_VERIFICATION,
    guildId,
    registrationHttp?.begin ?? discordOAuth?.begin,
    !!registrationHttp,
  );
  let worker: ReturnType<typeof setInterval> | undefined;
  let reconciling = false;
  let logWorker: ReturnType<typeof setInterval> | undefined;
  let delivering = false;
  let logWrites = 0;
  let unavailableSince: number | undefined;
  let workerFailed = false;
  let started = false;
  let stopping = false;
  const inFlight = new Set<Promise<void>>();

  const status = () => ({
    gateway:
      client.isReady() && client.guilds.cache.get(guildId)?.available === true,
    database: storage.isReady(),
  });
  const app = createHealthApp(status, () => started && !stopping);
  if (registrationHttp) {
    app.get(discordCallbackPath, registrationHttp.callback);
    app.post(registrationPath, registrationBody, registrationHttp.submit);
  } else if (discordOAuth) app.get(discordCallbackPath, discordOAuth.callback);
  const server = createServer(app);
  function emit(guild: Guild, event: LogEvent) {
    if (!started || stopping || guild.id !== guildId || !storage.isReady())
      return;
    if (logWrites >= 64) {
      logger.warn("Passive log ingestion at capacity");
      return;
    }
    logWrites++;
    const task = logging
      .enqueue(guild.id, event)
      .then(() => undefined)
      .catch((error) =>
        logger.warn(errorDetails(error), "Passive log persistence failed"),
      );
    inFlight.add(task);
    void task.finally(() => {
      logWrites--;
      inFlight.delete(task);
    });
  }
  function system(action: string) {
    const guild = client.guilds.cache.get(guildId);
    if (guild)
      emit(guild, {
        eventKey: action + ":" + Date.now(),
        category: "system-logs",
        action,
      });
  }
  registerGatewayLogs(client, emit);
  function inspectMessage(message: Parameters<typeof automatic.process>[0]) {
    if (!started || stopping || !storage.isReady()) return;
    const task = automatic.process(message);
    inFlight.add(task);
    void task.finally(() => inFlight.delete(task));
  }
  client.on(Events.MessageCreate, inspectMessage);
  client.on(Events.MessageUpdate, (before, after) => {
    if (before.partial || after.partial || before.content !== after.content)
      inspectMessage(after);
  });
  const panel = createManagerPanel(
    storage.management,
    management,
    logging,
    entrance,
    status,
    storage.setLanguage,
    logger,
    automatic,
    registration,
  );
  const route = createInteractionRouter({
    guildId,
    logger,
    management,
    panel,
    entrance,
    registrationEnabled: !!registrationHttp,
    record(event) {
      const guild = client.guilds.cache.get(guildId);
      if (guild) emit(guild, event);
    },
    status,
    getLanguage: storage.getLanguage,
    setLanguage: storage.setLanguage,
  });

  async function shutdown(reason: string, failed = false) {
    if (failed) process.exitCode = 1;
    if (stopping) return;
    stopping = true;
    clearInterval(worker);
    clearInterval(logWorker);
    logger.info({ reason }, "Shutting down");
    const deadline = setTimeout(() => {
      logger.fatal("Shutdown deadline exceeded");
      process.exit(1);
    }, 10000);
    deadline.unref();

    const closeHealth = new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (
          error &&
          (!("code" in error) || error.code !== "ERR_SERVER_NOT_RUNNING")
        )
          reject(error);
        else resolve();
      });
    });
    await Promise.allSettled(inFlight);
    const results = await Promise.allSettled([
      closeHealth,
      client.destroy(),
      storage.close(),
    ]);
    for (const result of results) {
      if (result.status === "rejected") {
        process.exitCode = 1;
        logger.error(errorDetails(result.reason), "Resource failed to close");
      }
    }
    clearTimeout(deadline);
  }

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("unhandledRejection", (error) => {
    logger.fatal(errorDetails(error), "Unhandled rejection");
    void shutdown("unhandled rejection", true);
  });
  process.on("uncaughtException", (error) => {
    logger.fatal(errorDetails(error), "Uncaught exception");
    void shutdown("uncaught exception", true);
  });

  server.on("error", (error) => {
    logger.error(errorDetails(error), "Health server error");
    void shutdown("health server error", true);
  });
  client.on(Events.Error, (error) =>
    logger.error(errorDetails(error), "Discord client error"),
  );
  client.on(Events.ShardError, (error, shardId) => {
    logger.warn(
      { ...errorDetails(error), shardId },
      "Discord Gateway shard error",
    );
  });
  client.on(Events.ShardDisconnect, () => system("gatewayDown"));
  client.on(Events.ShardResume, () => system("gatewayUp"));
  client.on(Events.GuildCreate, (guild) => {
    if (guild.id !== guildId) void shutdown("unexpected Discord guild", true);
  });
  client.on(Events.ClientReady, (readyClient) => {
    if (stopping) return;
    if (
      readyClient.application.id !== applicationId ||
      !readyClient.guilds.cache.has(guildId) ||
      readyClient.guilds.cache.some((guild) => guild.id !== guildId)
    ) {
      void shutdown("Discord application or guild scope mismatch", true);
      return;
    }
    started = true;
    system("gatewayReady");
    if (!logWorker) {
      logWorker = setInterval(() => {
        const guild = client.guilds.cache.get(guildId);
        if (!storage.isReady()) {
          unavailableSince ??= Date.now();
          return;
        }
        if (unavailableSince !== undefined && guild) {
          emit(guild, {
            eventKey: "dbDown:" + unavailableSince,
            category: "system-logs",
            action: "dbDown",
            after: { observedAt: unavailableSince },
          });
          unavailableSince = undefined;
          system("dbUp");
        }
        if (stopping || delivering || !guild?.available) return;
        delivering = true;
        const task = Promise.allSettled([
          logging.drain(guild),
          auditDelivery.drain(guild),
          automatic.cleanup(),
          registration?.worker(guild),
        ]).then((results) => {
          for (const result of results)
            if (result.status === "rejected")
              logger.warn(
                errorDetails(result.reason),
                "Log delivery worker failed",
              );
        });
        inFlight.add(task);
        void task.finally(() => {
          delivering = false;
          inFlight.delete(task);
        });
      }, 5000);
      logWorker.unref();
    }
    if (!worker) {
      const tick = () => {
        const guild = client.guilds.cache.get(guildId);
        if (stopping || reconciling || !guild?.available || !storage.isReady())
          return;
        reconciling = true;
        const task = management
          .reconcile(guild)
          .then(() => {
            if (workerFailed) system("workerReady");
            workerFailed = false;
          })
          .catch((error) => {
            logger.error(
              errorDetails(error),
              "Management reconciliation failed",
            );
            if (!workerFailed) system("workerError");
            workerFailed = true;
          });
        inFlight.add(task);
        void task.finally(() => {
          reconciling = false;
          inFlight.delete(task);
        });
      };
      worker = setInterval(tick, 15000);
      worker.unref();
      system("workerReady");
      tick();
    }
    logger.info({ guildId }, "Discord Gateway ready");
  });
  function runVerification(task: Promise<void>) {
    const handled = task.catch(() =>
      logger.warn("Verification member event failed"),
    );
    inFlight.add(handled);
    void handled.finally(() => inFlight.delete(handled));
  }
  client.on(Events.GuildMemberAdd, (target) => {
    if (started && !stopping && registration && storage.isReady())
      runVerification(registration.rejoin(target.guild, target));
  });
  client.on(Events.GuildMemberUpdate, (before, after) => {
    if (
      started &&
      !stopping &&
      registration &&
      storage.isReady() &&
      !before.partial
    )
      runVerification(registration.removedRole(before, after));
  });
  client.on(Events.GuildMemberRemove, (target) => {
    if (started && !stopping && registration && storage.isReady())
      runVerification(registration.departed(target));
  });
  client.on(Events.InteractionCreate, (interaction) => {
    if (!started || stopping) return;
    const task = route(interaction);
    inFlight.add(task);
    void task.finally(() => inFlight.delete(task));
  });

  try {
    server.listen(config.PORT, config.HOST);
    await storage.connect();
    if (!stopping) await client.login(config.DISCORD_TOKEN);
  } catch (error) {
    if (stopping) return;
    logger.fatal(errorDetails(error), "Service startup failed");
    await shutdown("startup failure", true);
  }
}

await main();
