import { loadEnvFile } from "node:process";
import { isIP } from "node:net";
import { z } from "zod";
import { isLoopbackHost } from "./db/pool.js";
import { validDiscordCallback } from "./verification/discord-oauth.js";
import { notificationActions } from "./management/notifications.js";

const snowflake = z
  .string()
  .regex(/^[1-9]\d{16,19}$/)
  .refine(
    (value) => /^\d+$/.test(value) && BigInt(value) <= 18446744073709551615n,
  );

const discordSchema = z.object({
  DISCORD_TOKEN: z.string().regex(/^[\w-]+\.[\w-]+\.[\w-]+$/),
  DISCORD_APPLICATION_ID: snowflake,
  DISCORD_TEST_GUILD_ID: snowflake,
});

const levels = [
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
] as const;

const databaseSchema = z.object({
  DATABASE_URL: z.string().refine((value) => {
    if (!/^postgres(?:ql)?:\/\//.test(value) || /[\s<>#]/.test(value))
      return false;
    try {
      const url = new URL(value);
      const params = url.searchParams;
      const mode = params.get("sslmode");
      const validParams = [...params.keys()].every(
        (key) =>
          ["sslmode", "sslrootcert"].includes(key) &&
          params.getAll(key).length === 1,
      );
      return (
        !!url.hostname &&
        !!decodeURIComponent(url.username) &&
        /^\/[^/]+$/.test(decodeURIComponent(url.pathname)) &&
        validParams &&
        (mode === null ||
          mode === "verify-full" ||
          (mode === "disable" && isLoopbackHost(url.hostname))) &&
        (!params.has("sslrootcert") ||
          (mode === "verify-full" && !!params.get("sslrootcert")))
      );
    } catch {
      return false;
    }
  }),
});

const runtimeSchema = discordSchema.extend({
  ...databaseSchema.shape,
  DISCORD_OAUTH_REDIRECT_URI: z
    .string()
    .refine(validDiscordCallback)
    .optional(),
  PLAYER_DM_ACTIONS: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((action) => action.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.enum(notificationActions))),
  PLAYER_DM_LANGUAGE: z.enum(["en", "ru", "az"]).default("en"),
  PLAYER_DM_APPEAL_URL: z
    .url({ protocol: /^https$/ })
    .max(500)
    .optional(),
  ENABLE_MEMBER_EVENTS: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  ENABLE_MESSAGE_CONTENT: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  ENABLE_TEST_VERIFICATION: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  ENABLE_SELF_SERVICE_VERIFICATION: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  VERIFICATION_SESSION_SECRET: z.string().min(43).max(256).optional(),
  HOST: z
    .string()
    .refine((value) => isIP(value) !== 0)
    .default("127.0.0.1"),
  PORT: z
    .string()
    .regex(/^\d{1,5}$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(65535))
    .default(3000),
  LOG_LEVEL: z.enum(levels).default("info"),
});

function validate<T>(schema: z.ZodType<T>, env: NodeJS.ProcessEnv): T {
  const result = schema.safeParse(env);
  if (result.success) return result.data;
  const keys = [
    ...new Set(result.error.issues.map((issue) => issue.path.join("."))),
  ];
  throw new Error("Invalid environment variables: " + keys.join(", "));
}

export function parseConfig(env: NodeJS.ProcessEnv) {
  const config = validate(runtimeSchema, env);
  if (
    config.ENABLE_SELF_SERVICE_VERIFICATION &&
    (!config.DISCORD_OAUTH_REDIRECT_URI ||
      !config.VERIFICATION_SESSION_SECRET ||
      !config.ENABLE_MEMBER_EVENTS)
  )
    throw new Error(
      "Self-service verification requires DISCORD_OAUTH_REDIRECT_URI, VERIFICATION_SESSION_SECRET and ENABLE_MEMBER_EVENTS=true",
    );
  return config;
}

export function parseDatabaseUrl(env: NodeJS.ProcessEnv) {
  return validate(databaseSchema, env).DATABASE_URL;
}

export function parseDiscordConfig(env: NodeJS.ProcessEnv) {
  return validate(discordSchema, env);
}

export function readEnvironment() {
  try {
    loadEnvFile();
  } catch (error) {
    if (!(
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    )) {
      throw new Error("Unable to load .env", { cause: error });
    }
  }
  return process.env;
}
