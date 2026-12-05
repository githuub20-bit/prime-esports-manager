import {
  boolean,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { prime } from "./schema.js";
import { guildSettings } from "./management.js";
import type { Policy, Action } from "../automod/policy.js";
import type { Match } from "../automod/detect.js";

const guild = () =>
  text("guild_id")
    .notNull()
    .references(() => guildSettings.guildId);
const utc = (name: string) => timestamp(name, { withTimezone: true });
export const autoPolicies = prime.table("automod_policies", {
  guildId: guild().primaryKey(),
  revision: integer().notNull().default(1),
  policy: jsonb().$type<Policy>().notNull(),
});
export const incidents = prime.table(
  "automod_incidents",
  {
    id: uuid().defaultRandom().primaryKey(),
    guildId: guild(),
    messageId: text("message_id").notNull(),
    channelId: text("channel_id").notNull(),
    userId: text("user_id").notNull(),
    matches: jsonb().$type<Match[]>().notNull(),
    severity: integer().notNull(),
    action: text().$type<Action>().notNull(),
    status: text().notNull(),
    review: text().notNull().default("pending"),
    point: boolean().notNull(),
    deleted: boolean().notNull().default(false),
    warned: boolean().notNull().default(false),
    timedOut: boolean("timed_out").notNull().default(false),
    operationId: uuid("operation_id"),
    caseNumber: text("case_number"),
    evidence: text(),
    evidenceUntil: utc("evidence_until"),
    createdAt: utc("created_at").notNull().defaultNow(),
  },
  (row) => [
    uniqueIndex("automod_message").on(row.guildId, row.messageId),
    index("automod_history").on(row.guildId, row.createdAt),
    index("automod_player_history").on(row.guildId, row.userId, row.createdAt),
    index("automod_evidence").on(row.guildId, row.evidenceUntil),
  ],
);
