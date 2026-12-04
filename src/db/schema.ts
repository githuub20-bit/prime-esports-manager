import { sql } from "drizzle-orm";
import { check, pgSchema, primaryKey, text } from "drizzle-orm/pg-core";
import type { Language } from "../localization.js";

export const prime = pgSchema("prime_manager");

export const languagePreferences = prime.table(
  "language_preferences",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    language: text().$type<Language>().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.guildId, table.userId] }),
    check(
      "language_preferences_supported_language",
      sql`${table.language} in ('en', 'ru', 'az')`,
    ),
  ],
);
