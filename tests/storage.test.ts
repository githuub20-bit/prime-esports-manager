import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, it, vi } from "vitest";
import { createPool } from "../src/db/pool.js";
import { createStorage } from "../src/storage.js";

vi.mock("../src/db/pool.js", () => ({ createPool: vi.fn() }));

it("uses migrated PostgreSQL storage, isolates preferences, and tracks readiness", async () => {
  const postgres = new PGlite();
  const pool = Object.assign(new EventEmitter(), {
    query: vi.fn(
      async (config: { text: string; rowMode?: "array" }, values: unknown[]) =>
        postgres.query(
          config.text,
          values,
          config.rowMode ? { rowMode: config.rowMode } : {},
        ),
    ),
    end: vi.fn().mockResolvedValue(undefined),
  });
  vi.mocked(createPool).mockReturnValue(
    pool as unknown as ReturnType<typeof createPool>,
  );
  const onError = vi.fn();
  const storage = createStorage(
    "postgresql://bot@localhost/prime_test",
    onError,
  );

  try {
    expect(storage.isReady()).toBe(false);
    await expect(storage.connect()).rejects.toThrow();
    expect(storage.isReady()).toBe(false);

    await migrate(drizzle(postgres), {
      migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
    });
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await storage.connect();
    expect(storage.isReady()).toBe(true);
    expect(await storage.getLanguage("1", "2")).toBeUndefined();
    await storage.setLanguage("1", "2", "ru");
    await storage.setLanguage("2", "2", "ru");
    await storage.setLanguage("1", "2", "en");
    expect(await storage.getLanguage("1", "2")).toBe("en");
    expect(await storage.getLanguage("2", "2")).toBe("ru");
    expect(await storage.getLanguage("1", "3")).toBeUndefined();
    await expect(
      postgres.exec(
        "insert into prime_manager.language_preferences values ('1', '3', 'fr')",
      ),
    ).rejects.toMatchObject({ code: "23514" });

    pool.query.mockRejectedValueOnce(new Error("offline"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(storage.isReady()).toBe(false);
    expect(onError).toHaveBeenCalledOnce();

    // Await the embedded database probe as well as the timer callback.
    await vi.advanceTimersByTimeAsync(5000);
    await pool.query.mock.results.at(-1)?.value;
    expect(storage.isReady()).toBe(true);
  } finally {
    await storage.close();
    vi.useRealTimers();
    await postgres.close();
  }

  expect(storage.isReady()).toBe(false);
  expect(pool.end).toHaveBeenCalledOnce();
}, 15000);
