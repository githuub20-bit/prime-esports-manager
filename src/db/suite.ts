import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { prime } from "./schema.js";
import { guildSettings } from "./management.js";
import type { Language } from "../localization.js";

const guild = () =>
  text("guild_id")
    .notNull()
    .references(() => guildSettings.guildId);
const utc = (name: string) => timestamp(name, { withTimezone: true });

export const loggingPolicies = prime.table(
  "logging_policies",
  {
    guildId: guild(),
    category: text().notNull(),
    enabled: boolean().notNull(),
    retentionDays: integer("retention_days").notNull().default(30),
    language: text().$type<Language>().notNull().default("en"),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.category] }),
    check("logging_retention_range", sql`${t.retentionDays} between 1 and 90`),
    check("logging_locale", sql`${t.language} in ('en','ru','az')`),
  ],
);

export type SafeState = Record<string, string | number | boolean | null>;
export const gatewayLogs = prime.table(
  "gateway_logs",
  {
    id: uuid().defaultRandom().primaryKey(),
    guildId: guild(),
    eventKey: text("event_key").notNull(),
    category: text().notNull(),
    action: text().notNull(),
    actorId: text("actor_id"),
    targetId: text("target_id"),
    before: jsonb().$type<SafeState>(),
    after: jsonb().$type<SafeState>(),
    createdAt: utc("created_at").notNull().defaultNow(),
    retainUntil: utc("retain_until").notNull(),
    delivery: text().notNull().default("queued"),
    attempts: integer().notNull().default(0),
    nextAttempt: utc("next_attempt").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("gateway_logs_event").on(t.guildId, t.eventKey),
    index("gateway_logs_delivery").on(t.guildId, t.delivery, t.nextAttempt),
    index("gateway_logs_retention").on(t.guildId, t.retainUntil),
  ],
);

export type EntranceCopy = {
  welcome?: string;
  rules?: string;
  instructions?: string;
};
export interface EntranceConfig {
  entranceChannel?: string;
  rulesChannel?: string;
  verifyChannel?: string;
  verifyLogs?: string;
  verified?: string;
  unverified?: string;
  testRole?: string;
  official?: string;
  artwork?: string;
  copy?: Partial<Record<Language, EntranceCopy>>;
  publicAz?: boolean;
}

export const entranceSettings = prime.table("entrance_settings", {
  guildId: guild().primaryKey(),
  config: jsonb().$type<EntranceConfig>().notNull().default({}),
});

export const entranceMessages = prime.table(
  "entrance_messages",
  {
    guildId: guild(),
    slot: text().$type<"entrance" | "verification">().notNull(),
    channelId: text("channel_id").notNull(),
    messageId: text("message_id"),
    state: text().notNull(),
    marker: text().notNull(),
    updatedAt: utc("updated_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.slot] }),
    check(
      "entrance_message_slot",
      sql`${t.slot} in ('entrance','verification')`,
    ),
    check(
      "entrance_message_state",
      sql`${t.state} in ('sending','ready','uncertain')`,
    ),
    uniqueIndex("entrance_message_identity").on(t.guildId, t.messageId),
  ],
);
