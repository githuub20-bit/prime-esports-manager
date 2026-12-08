import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  jsonb,
  primaryKey,
  text,
  timestamp,
  uuid,
  foreignKey,
} from "drizzle-orm/pg-core";
import { prime } from "./schema.js";
import { guildSettings } from "./management.js";

export type WebSession = { id: string; csrf: string };
export type WebChallenge = { verifier: string; binding: string };

export const webMemberPolicies = prime.table(
  "web_member_policies",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guildSettings.guildId),
    userId: text("user_id").notNull(),
    capability: text().notNull(),
    allowed: boolean().notNull(),
  },
  (row) => [primaryKey({ columns: [row.guildId, row.userId, row.capability] })],
);

export const platformStaffRoles = prime.table(
  "platform_staff_roles",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guildSettings.guildId),
    id: uuid().defaultRandom().notNull(),
    name: text().notNull(),
    description: text().notNull().default(""),
    color: text().notNull().default("#a99bff"),
    grants: jsonb().$type<string[]>().notNull().default([]),
  },
  (row) => [primaryKey({ columns: [row.guildId, row.id] })],
);

export const platformStaff = prime.table(
  "platform_staff",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guildSettings.guildId),
    userId: text("user_id").notNull(),
    roleId: uuid("role_id"),
    title: text().notNull().default("Staff"),
    status: text()
      .$type<"invited" | "active" | "suspended" | "revoked">()
      .notNull()
      .default("invited"),
    web: boolean().notNull().default(false),
    bot: boolean().notNull().default(false),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    invitedBy: text("invited_by").notNull(),
    note: text().notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    firstLoginAt: timestamp("first_login_at", { withTimezone: true }),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  },
  (row) => [
    primaryKey({ columns: [row.guildId, row.userId] }),
    foreignKey({
      columns: [row.guildId, row.roleId],
      foreignColumns: [platformStaffRoles.guildId, platformStaffRoles.id],
    }),
    index("platform_staff_role").on(row.guildId, row.roleId),
    check(
      "platform_staff_status",
      sql`${row.status} in ('invited','active','suspended','revoked')`,
    ),
  ],
);

export const webAuthRecords = prime.table(
  "web_auth_records",
  {
    key: text().primaryKey(),
    kind: text().$type<"session" | "challenge">().notNull(),
    value: jsonb().$type<WebSession | WebChallenge>().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (row) => [
    check("web_auth_kind", sql`${row.kind} in ('session', 'challenge')`),
    index("web_auth_expiry").on(row.kind, row.expiresAt),
  ],
);
