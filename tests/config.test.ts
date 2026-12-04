import { describe, expect, it } from "vitest";
import {
  parseConfig,
  parseDatabaseUrl,
  parseDiscordConfig,
} from "../src/config.js";

const env = {
  DISCORD_TOKEN: "fixture.only.invalid",
  DISCORD_APPLICATION_ID: "100000000000000001",
  DISCORD_TEST_GUILD_ID: "100000000000000002",
  DATABASE_URL: "postgresql://bot:fixture@127.0.0.1/prime_test",
};

describe("environment", () => {
  it("defaults to a loopback health listener and normalizes the port", () => {
    expect(parseConfig(env)).toMatchObject({
      HOST: "127.0.0.1",
      PORT: 3000,
      LOG_LEVEL: "info",
    });
    expect(parseConfig({ ...env, PORT: "4000", HOST: "::1" }).PORT).toBe(4000);
  });

  it.each([
    ["PORT", "0"],
    ["PORT", "65536"],
    ["PORT", "30x"],
    ["HOST", "bad address"],
    ["LOG_LEVEL", "verbose"],
    ["DISCORD_TEST_GUILD_ID", "99999999999999999999"],
    ["DISCORD_APPLICATION_ID", "invalid"],
    ["DATABASE_URL", "https://example.test"],
    ["DATABASE_URL", "postgresql://bot@example.test"],
    ["DATABASE_URL", "postgresql://bot@example.test/db?sslmode=disable"],
    ["DATABASE_URL", "postgresql://bot@example.test/db?sslmode=no-verify"],
    ["DATABASE_URL", "postgresql://bot@example.test/db?host=other.test"],
    [
      "DATABASE_URL",
      "postgresql://bot@example.test/db?sslmode=verify-full&sslmode=disable",
    ],
  ])("rejects invalid %s", (key, value) => {
    expect(() => parseConfig({ ...env, [key]: value })).toThrow(key);
  });

  it("reports only variable names, leaving rejected values out of the error", () => {
    expect(() =>
      parseConfig({
        DISCORD_TOKEN: "sensitive-fixture",
        DATABASE_URL: "fixture-secret",
      }),
    ).toThrow(
      /^Invalid environment variables: DISCORD_TOKEN, DISCORD_APPLICATION_ID, DISCORD_TEST_GUILD_ID, DATABASE_URL$/,
    );
  });

  it("accepts an encoded password and verified TLS and needs no Discord settings for migrations", () => {
    const DATABASE_URL =
      "postgresql://bot.project:p%40ss@pooler.example.test:5432/postgres?sslmode=verify-full";
    expect(parseDatabaseUrl({ DATABASE_URL })).toBe(DATABASE_URL);
  });

  it("allows command registration without database settings", () => {
    expect(parseDiscordConfig({ ...env, DATABASE_URL: "" })).not.toHaveProperty(
      "DATABASE_URL",
    );
  });
});
