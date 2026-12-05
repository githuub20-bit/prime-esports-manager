import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { prime } from "./schema.js";
import { guildSettings } from "./management.js";

const guild = () =>
  text("guild_id")
    .notNull()
    .references(() => guildSettings.guildId);
const date = (name: string) => timestamp(name, { withTimezone: true });
export const verificationSettings = prime.table("verification_settings", {
  guildId: guild().primaryKey(),
  enabled: boolean().notNull().default(true),
});
export const verificationSessions = prime.table(
  "verification_sessions",
  {
    guildId: guild(),
    userId: text("user_id").notNull(),
    key: text().notNull(),
    phase: text().notNull(),
    expiresAt: date("expires_at").notNull(),
    createdAt: date("created_at").notNull().defaultNow(),
  },
  (row) => [
    primaryKey({ columns: [row.guildId, row.userId] }),
    uniqueIndex("verification_session_key").on(row.key),
    index("verification_session_expiry").on(row.expiresAt),
  ],
);
export const registrations = prime.table(
  "verification_registrations",
  {
    guildId: guild(),
    userId: text("user_id").notNull(),
    nickname: text().notNull(),
    username: text(),
    source: text().notNull().default("self_reported"),
    officialAccountId: text("official_account_id"),
    status: text().notNull(),
    joinedAt: date("joined_at"),
    retryAt: date("retry_at"),
    createdAt: date("created_at").notNull().defaultNow(),
    updatedAt: date("updated_at").notNull().defaultNow(),
  },
  (row) => [
    primaryKey({ columns: [row.guildId, row.userId] }),
    uniqueIndex("verification_nickname_unique")
      .on(row.guildId, sql`lower(${row.nickname} collate "C")`)
      .where(sql`status <> 'reset'`),
    uniqueIndex("verification_official_account_unique")
      .on(row.guildId, row.officialAccountId)
      .where(sql`status <> 'reset'`),
    index("verification_pending").on(row.guildId, row.status, row.retryAt),
    index("verification_registered_date").on(row.guildId, row.createdAt),
    check(
      "verification_registration_status",
      sql`${row.status} in ('pending','verified','restricted','reset')`,
    ),
    check(
      "verification_registration_source",
      sql`(${row.source} = 'self_reported' and ${row.officialAccountId} is null) or (${row.source} = 'official_prime_api' and ${row.officialAccountId} is not null)`,
    ),
    check(
      "verification_nickname_format",
      sql`${row.nickname} collate "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{2,14}$'`,
    ),
  ],
);
export const verificationHistory = prime.table(
  "verification_history",
  {
    id: uuid().defaultRandom().primaryKey(),
    guildId: guild(),
    userId: text("user_id").notNull(),
    actorId: text("actor_id").notNull(),
    action: text().notNull(),
    before: text(),
    nickname: text(),
    reason: text(),
    createdAt: date("created_at").notNull().defaultNow(),
  },
  (row) => [
    index("verification_history_guild").on(row.guildId, row.createdAt),
    index("verification_history_player").on(
      row.guildId,
      row.userId,
      row.createdAt,
    ),
  ],
);
