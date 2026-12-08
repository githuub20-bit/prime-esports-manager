import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vitest";
import type { ManagementStore } from "../src/management/store.js";
import { createWebAuthStore } from "../src/management/web-auth-store.js";

test("durable web records survive service reconstruction, revoke sessions and consume bound challenges exactly once", async () => {
  const pg = new PGlite();
  try {
    const db = drizzle(pg);
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
    });
    const start = () =>
      createWebAuthStore(db as unknown as ManagementStore["db"]);
    const first = start();
    expect(
      await first.sessions.add(
        "hashed-session",
        { id: "staff", csrf: "fixture" },
        60_000,
        1,
      ),
    ).toBe(true);
    expect(
      await first.sessions.add(
        "second",
        { id: "staff", csrf: "fixture" },
        60_000,
        1,
      ),
    ).toBe(false);
    expect(
      await first.challenges.add(
        "hashed-state",
        { binding: "bound", verifier: "fixture" },
        60_000,
        1,
      ),
    ).toBe(true);
    const next = start();
    expect(await next.sessions.get("hashed-session")).toEqual({
      id: "staff",
      csrf: "fixture",
    });
    expect(
      await next.challenges.consume("hashed-state", "wrong"),
    ).toBeUndefined();
    const callbacks = await Promise.all([
      first.challenges.consume("hashed-state", "bound"),
      next.challenges.consume("hashed-state", "bound"),
    ]);
    expect(callbacks.filter(Boolean)).toEqual([
      { binding: "bound", verifier: "fixture" },
    ]);
    await next.sessions.remove("hashed-session");
    expect(await first.sessions.get("hashed-session")).toBeUndefined();
    await first.sessions.add(
      "expired",
      { id: "staff", csrf: "fixture" },
      -1000,
      1,
    );
    expect(await next.sessions.get("expired")).toBeUndefined();
  } finally {
    await pg.close();
  }
}, 30_000);

test("migration 0007 grants only the session-store privileges to the runtime role", async () => {
  const pg = new PGlite();
  try {
    await migrate(drizzle(pg), {
      migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
    });
    await pg.exec("create role prime_bot");
    await pg.exec(
      await readFile(
        new URL("../drizzle/grant-prime-bot.sql", import.meta.url),
        "utf8",
      ),
    );
    await pg.exec("set role prime_bot");
    const store = createWebAuthStore(
      drizzle(pg) as unknown as ManagementStore["db"],
    );
    expect(
      await store.sessions.add(
        "test",
        { id: "staff", csrf: "fixture" },
        60_000,
        10,
      ),
    ).toBe(true);
    expect(await store.sessions.get("test")).toEqual({
      id: "staff",
      csrf: "fixture",
    });
    await expect(
      pg.exec("update prime_manager.web_auth_records set expires_at = now()"),
    ).rejects.toMatchObject({ code: "42501" });
    await store.sessions.remove("test");
    expect(await store.sessions.get("test")).toBeUndefined();
  } finally {
    await pg.close();
  }
}, 30_000);
