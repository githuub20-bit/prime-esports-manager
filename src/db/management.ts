import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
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

const utc = (name: string) => timestamp(name, { withTimezone: true });
export const guildSettings = prime.table("guild_settings", {
  guildId: text("guild_id").primaryKey(),
  nextCase: bigint("next_case", { mode: "bigint" })
    .notNull()
    .default(sql`1`),
});
const guild = () =>
  text("guild_id")
    .notNull()
    .references(() => guildSettings.guildId);
const roleId = () => text("role_id").notNull();

export const staffPolicies = prime.table(
  "staff_policies",
  {
    guildId: guild(),
    roleId: roleId(),
    capability: text().notNull(),
    allowed: boolean().notNull(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.roleId, t.capability] })],
);

export const rolePolicies = prime.table(
  "role_policies",
  {
    guildId: guild(),
    roleId: roleId(),
    assignable: boolean().notNull(),
    protected: boolean().notNull(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.roleId] })],
);

export const logDestinations = prime.table(
  "log_destinations",
  {
    guildId: guild(),
    category: text().notNull(),
    channelId: text("channel_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.category] })],
);

export interface OperationData {
  amount?: number;
  duration?: number;
  channelId?: string;
  previousSendMessages?: boolean | null;
  hadOverwrite?: boolean;
  relatedId?: string;
  roleId?: string;
  assignmentStartedAt?: number;
  previousExpiresAt?: number;
}
export const operations = prime.table(
  "management_operations",
  {
    id: uuid().defaultRandom().primaryKey(),
    interactionId: text("interaction_id").notNull(),
    guildId: guild(),
    actorId: text("actor_id").notNull(),
    targetId: text("target_id").notNull(),
    kind: text().notNull(),
    reason: text().notNull(),
    status: text().notNull(),
    caseNumber: bigint("case_number", { mode: "bigint" }),
    subject: text(),
    data: jsonb().$type<OperationData>().notNull().default({}),
    result: text(),
    createdAt: utc("created_at").notNull().defaultNow(),
    updatedAt: utc("updated_at").notNull().defaultNow(),
    expiresAt: utc("expires_at"),
  },
  (t) => [
    uniqueIndex("operations_interaction").on(t.guildId, t.interactionId),
    uniqueIndex("operations_case").on(t.guildId, t.caseNumber),
    index("operations_history").on(t.guildId, t.targetId, t.createdAt),
    uniqueIndex("operations_running_subject")
      .on(t.guildId, t.subject)
      .where(sql`status in ('running', 'uncertain') and subject is not null`),
  ],
);

export const assignments = prime.table(
  "temporary_assignments",
  {
    id: uuid().defaultRandom().primaryKey(),
    guildId: guild(),
    userId: text("user_id").notNull(),
    roleId: roleId(),
    actorId: text("actor_id").notNull(),
    reason: text().notNull(),
    status: text().notNull(),
    createdAt: utc("created_at").notNull().defaultNow(),
    startsAt: utc("starts_at").notNull().defaultNow(),
    expiresAt: utc("expires_at").notNull(),
    updatedAt: utc("updated_at").notNull().defaultNow(),
    retryAt: utc("retry_at"),
    retries: integer().notNull().default(0),
    revokedBy: text("revoked_by"),
    revocationReason: text("revocation_reason"),
    revokedAt: utc("revoked_at"),
    result: text(),
  },
  (t) => [
    uniqueIndex("temporary_owned_role")
      .on(t.guildId, t.userId, t.roleId)
      .where(sql`status in ('pending','active','processing','uncertain')`),
    index("temporary_due").on(t.guildId, t.status, t.expiresAt, t.retryAt),
  ],
);

export const auditEvents = prime.table(
  "audit_events",
  {
    id: uuid().defaultRandom().primaryKey(),
    guildId: guild(),
    actorId: text("actor_id").notNull(),
    targetId: text("target_id"),
    action: text().notNull(),
    reason: text(),
    outcome: text().notNull(),
    referenceId: uuid("reference_id"),
    correlationId: text("correlation_id"),
    state: jsonb().$type<Record<string, string | number | boolean | null>>(),
    category: text().notNull(),
    delivery: text().notNull().default("pending"),
    deliveryAttempts: integer("delivery_attempts").notNull().default(0),
    nextDeliveryAt: utc("next_delivery_at").notNull().defaultNow(),
    createdAt: utc("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("audit_guild_created").on(t.guildId, t.createdAt),
    index("audit_pending_delivery").on(t.guildId, t.delivery, t.nextDeliveryAt),
  ],
);
