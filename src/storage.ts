import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { createManagementStore } from "./management/store.js";
import { createPool } from "./db/pool.js";
import { entranceSettings, loggingPolicies } from "./db/suite.js";
import { guildSettings } from "./db/management.js";
import { languagePreferences } from "./db/schema.js";
import { autoPolicies, incidents } from "./db/automod.js";
import {
  registrations,
  verificationHistory,
  verificationSessions,
  verificationSettings,
} from "./db/verification.js";
import type { Language } from "./localization.js";

export function createStorage(uri: string, onError: (error: unknown) => void) {
  const pool = createPool(uri);
  const db = drizzle(pool);
  let ready = false;
  let closed = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  let probing = false;

  pool.on("error", (error) => {
    ready = false;
    onError(error);
  });

  async function probe() {
    // Verify both connectivity and access to the migrated table without reading any rows.
    await db
      .select({ language: languagePreferences.language })
      .from(languagePreferences)
      .limit(0);
    await db
      .select({ guildId: guildSettings.guildId })
      .from(guildSettings)
      .limit(0);
    await db
      .select({ guildId: entranceSettings.guildId })
      .from(entranceSettings)
      .limit(0);
    await db
      .select({ guildId: loggingPolicies.guildId })
      .from(loggingPolicies)
      .limit(0);
    await db
      .select({ guildId: autoPolicies.guildId })
      .from(autoPolicies)
      .limit(0);
    await db.select({ guildId: incidents.guildId }).from(incidents).limit(0);
    await Promise.all([
      db
        .select({ guildId: registrations.guildId })
        .from(registrations)
        .limit(0),
      db
        .select({ guildId: verificationHistory.guildId })
        .from(verificationHistory)
        .limit(0),
      db
        .select({ guildId: verificationSessions.guildId })
        .from(verificationSessions)
        .limit(0),
      db
        .select({ guildId: verificationSettings.guildId })
        .from(verificationSettings)
        .limit(0),
    ]);
  }

  async function monitor() {
    if (probing || closed) return;
    probing = true;
    try {
      await probe();
      ready = !closed;
    } catch (error) {
      if (ready) onError(error);
      ready = false;
    } finally {
      probing = false;
    }
  }

  return {
    management: createManagementStore(db),
    async connect() {
      await probe();
      if (closed) return;
      ready = true;
      timer = setInterval(() => void monitor(), 5000);
      timer.unref();
    },
    isReady: () => ready,
    async close() {
      closed = true;
      ready = false;
      clearInterval(timer);
      await pool.end();
    },
    async getLanguage(guildId: string, userId: string) {
      const [preference] = await db
        .select({ language: languagePreferences.language })
        .from(languagePreferences)
        .where(
          and(
            eq(languagePreferences.guildId, guildId),
            eq(languagePreferences.userId, userId),
          ),
        );
      return preference?.language;
    },
    async setLanguage(guildId: string, userId: string, language: Language) {
      await db
        .insert(languagePreferences)
        .values({ guildId, userId, language })
        .onConflictDoUpdate({
          target: [languagePreferences.guildId, languagePreferences.userId],
          set: { language },
        });
    },
  };
}
