import {
  and,
  desc,
  eq,
  inArray,
  lt,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  assignments,
  auditEvents,
  guildSettings,
  logDestinations,
  operations,
  rolePolicies,
  staffPolicies,
} from "../db/management.js";
import { auditCorrelation } from "./audit-context.js";

export type Operation = typeof operations.$inferSelect;
export type Assignment = typeof assignments.$inferSelect;
export type Audit = typeof auditEvents.$inferInsert;
export type AuditRow = typeof auditEvents.$inferSelect;
export const activeOwnership = ["pending", "active", "processing", "uncertain"];
export const pageSize = 5;

export function createManagementStore(db: NodePgDatabase) {
  return {
    db,
    async initialize(guildId: string) {
      await db.insert(guildSettings).values({ guildId }).onConflictDoNothing();
    },
    async policies(guildId: string) {
      const [staff, roles] = await Promise.all([
        db
          .select()
          .from(staffPolicies)
          .where(eq(staffPolicies.guildId, guildId)),
        db.select().from(rolePolicies).where(eq(rolePolicies.guildId, guildId)),
      ]);
      return {
        staff,
        roles,
        protectedRoles: new Set([
          ...staff.map((p) => p.roleId),
          ...roles.filter((p) => p.protected).map((p) => p.roleId),
        ]),
      };
    },
    async findOperation(guildId: string, id: string) {
      const [row] = await db
        .select()
        .from(operations)
        .where(and(eq(operations.guildId, guildId), eq(operations.id, id)));
      return row;
    },
    async createOperation(
      values: typeof operations.$inferInsert,
      numbered = false,
    ) {
      return db.transaction(async (tx) => {
        await tx
          .insert(guildSettings)
          .values({ guildId: values.guildId })
          .onConflictDoNothing();
        if (numbered) {
          const [counter] = await tx
            .update(guildSettings)
            .set({ nextCase: sql`${guildSettings.nextCase} + 1` })
            .where(eq(guildSettings.guildId, values.guildId))
            .returning({ number: guildSettings.nextCase });
          if (!counter) throw new Error("Missing case counter");
          values = { ...values, caseNumber: counter.number - 1n };
        }
        const [row] = await tx
          .insert(operations)
          .values(values)
          .onConflictDoNothing()
          .returning();
        return row;
      });
    },
    async updateOperation(
      guildId: string,
      id: string,
      from: string,
      values: Partial<typeof operations.$inferInsert>,
    ) {
      const [row] = await db
        .update(operations)
        .set({ ...values, updatedAt: new Date() })
        .where(
          and(
            eq(operations.guildId, guildId),
            eq(operations.id, id),
            eq(operations.status, from),
          ),
        )
        .returning();
      return row;
    },
    async completeOperation(
      guildId: string,
      id: string,
      values: Partial<typeof operations.$inferInsert>,
      event: Audit,
    ) {
      return db.transaction(async (tx) => {
        const [operation] = await tx
          .update(operations)
          .set({ ...values, updatedAt: new Date() })
          .where(
            and(
              eq(operations.guildId, guildId),
              eq(operations.id, id),
              eq(operations.status, "running"),
            ),
          )
          .returning();
        if (!operation)
          throw new Error("Operation record could not be completed");
        const [audit] = await tx.insert(auditEvents).values(event).returning();
        if (!audit) throw new Error("Completion audit was not persisted");
        return { operation, audit };
      });
    },
    async claimConfirmation(guildId: string, id: string, actorId: string) {
      const [row] = await db
        .update(operations)
        .set({ status: "running", updatedAt: new Date() })
        .where(
          and(
            eq(operations.guildId, guildId),
            eq(operations.id, id),
            eq(operations.actorId, actorId),
            eq(operations.status, "pending"),
            sql`${operations.expiresAt} > now()`,
          ),
        )
        .returning();
      return row;
    },
    async operationPage(guildId: string, filters: SQL[], page = 0) {
      return db
        .select()
        .from(operations)
        .where(and(eq(operations.guildId, guildId), ...filters))
        .orderBy(desc(operations.createdAt), desc(operations.id))
        .limit(pageSize + 1)
        .offset(page * pageSize);
    },
    async temporary(guildId: string, filters: SQL[], page = 0) {
      return db
        .select()
        .from(assignments)
        .where(and(eq(assignments.guildId, guildId), ...filters))
        .orderBy(desc(assignments.createdAt), desc(assignments.id))
        .limit(pageSize + 1)
        .offset(page * pageSize);
    },
    async reserveTemporary(values: typeof assignments.$inferInsert) {
      const [row] = await db
        .insert(assignments)
        .values(values)
        .onConflictDoNothing()
        .returning();
      return row;
    },
    async updateTemporary(
      guildId: string,
      id: string,
      from: string,
      values: Partial<typeof assignments.$inferInsert>,
      condition?: SQL,
    ) {
      const [row] = await db
        .update(assignments)
        .set({ ...values, updatedAt: new Date() })
        .where(
          and(
            eq(assignments.guildId, guildId),
            eq(assignments.id, id),
            eq(assignments.status, from),
            condition,
          ),
        )
        .returning();
      return row;
    },
    async due(guildId: string, now: Date) {
      return db
        .select()
        .from(assignments)
        .where(
          and(
            eq(assignments.guildId, guildId),
            eq(assignments.status, "active"),
            lte(assignments.expiresAt, now),
            or(
              sql`${assignments.retryAt} is null`,
              lte(assignments.retryAt, now),
            ),
          ),
        )
        .orderBy(assignments.expiresAt)
        .limit(10);
    },
    async recover(guildId: string) {
      const stale = new Date(Date.now() - 15 * 60_000);
      const expired = new Date();
      await db
        .update(operations)
        .set({
          status: "expired",
          result: "confirmation-expired",
          updatedAt: expired,
        })
        .where(
          and(
            eq(operations.guildId, guildId),
            eq(operations.status, "pending"),
            lt(operations.expiresAt, expired),
          ),
        );
      await db
        .update(operations)
        .set({ status: "uncertain", result: "interrupted", updatedAt: expired })
        .where(
          and(
            eq(operations.guildId, guildId),
            eq(operations.status, "running"),
            lt(operations.updatedAt, stale),
          ),
        );
      return db
        .select()
        .from(assignments)
        .where(
          and(
            eq(assignments.guildId, guildId),
            inArray(assignments.status, ["pending", "processing"]),
            lt(assignments.updatedAt, stale),
          ),
        )
        .orderBy(assignments.updatedAt)
        .limit(10);
    },
    async audit(values: Audit) {
      const [row] = await db
        .insert(auditEvents)
        .values({
          ...values,
          correlationId: values.correlationId ?? auditCorrelation.getStore(),
        })
        .returning();
      return row;
    },
    async destination(guildId: string, category: string) {
      const [row] = await db
        .select()
        .from(logDestinations)
        .where(
          and(
            eq(logDestinations.guildId, guildId),
            eq(logDestinations.category, category),
          ),
        );
      return row?.channelId;
    },
  };
}
export type ManagementStore = ReturnType<typeof createManagementStore>;
