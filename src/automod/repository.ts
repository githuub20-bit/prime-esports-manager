import { and, count, desc, eq, gte, lte, sql } from "drizzle-orm";
import { autoPolicies, incidents } from "../db/automod.js";
import { auditEvents } from "../db/management.js";
import type { ManagementStore } from "../management/store.js";
import { auditCorrelation } from "../management/audit-context.js";
import { defaults, policySchema, type Policy } from "./policy.js";

export type Incident = typeof incidents.$inferSelect;
type NewIncident = typeof incidents.$inferInsert;
type Step = Policy["punishment"][number]["steps"][number];
type Escalation = Policy["punishment"][number];
const day = 86_400_000;

export function repository(store: ManagementStore, guildId: string) {
  const db = store.db;
  const scope = eq(incidents.guildId, guildId);
  const policyScope = eq(autoPolicies.guildId, guildId);
  const points = (userId: string, escalation: Escalation) =>
    and(
      scope,
      eq(incidents.userId, userId),
      eq(incidents.point, true),
      gte(incidents.createdAt, new Date(Date.now() - escalation.days * day)),
      escalation.category
        ? sql`${incidents.matches} @> ${JSON.stringify([{ category: escalation.category }])}::jsonb`
        : undefined,
      escalation.severity !== undefined
        ? eq(incidents.severity, escalation.severity)
        : undefined,
    );
  const nextStep = (escalation: Escalation, previous: number) =>
    [...escalation.steps]
      .sort((a, b) => b.count - a.count)
      .find((item) => previous + 1 >= item.count);
  return {
    async load() {
      const [row] = await db.select().from(autoPolicies).where(policyScope);
      return row
        ? { revision: row.revision, policy: policySchema.parse(row.policy) }
        : { revision: 0, policy: defaults };
    },
    async save(
      revision: number,
      policy: Policy,
      actorId: string,
      section: string,
    ) {
      await store.initialize(guildId);
      return db.transaction(async (tx) => {
        const result =
          revision === 0
            ? await tx
                .insert(autoPolicies)
                .values({ guildId, policy })
                .onConflictDoNothing()
                .returning()
            : await tx
                .update(autoPolicies)
                .set({ revision: revision + 1, policy })
                .where(and(policyScope, eq(autoPolicies.revision, revision)))
                .returning();
        if (!result.length) return false;
        if (section === "settings" && policy.settings.evidenceDays === 0)
          await tx
            .update(incidents)
            .set({ evidence: null, evidenceUntil: null })
            .where(and(scope, sql`${incidents.evidenceUntil} is not null`));
        else if (section === "settings")
          await tx
            .update(incidents)
            .set({
              evidenceUntil: sql`least(${incidents.evidenceUntil}, ${incidents.createdAt} + (${policy.settings.evidenceDays} * interval '1 day'))`,
            })
            .where(and(scope, sql`${incidents.evidenceUntil} is not null`));
        await tx.insert(auditEvents).values({
          guildId,
          actorId,
          category: "automod-config-logs",
          action: "automod.configuration",
          outcome: "saved",
          correlationId: auditCorrelation.getStore(),
          state: { section, revision: revision + 1 },
        });
        return true;
      });
    },
    async claim(
      revision: number,
      record: Omit<NewIncident, "guildId">,
      escalation?: Policy["punishment"][number],
    ) {
      return db.transaction(async (tx) => {
        const [current] = await tx
          .select({ revision: autoPolicies.revision })
          .from(autoPolicies)
          .where(policyScope)
          .for("update");
        if (current?.revision !== revision) return;
        let step: Step | undefined;
        if (escalation && record.point) {
          const [prior] = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(incidents)
            .where(points(record.userId, escalation));
          step = nextStep(escalation, prior?.count ?? 0);
        }
        const [row] = await tx
          .insert(incidents)
          .values({ ...record, guildId, action: step?.action ?? record.action })
          .onConflictDoNothing()
          .returning();
        return row && { row, step };
      });
    },
    async previewEscalation(userId: string, escalation: Escalation) {
      const [prior] = await db
        .select({ count: count() })
        .from(incidents)
        .where(points(userId, escalation));
      return nextStep(escalation, prior?.count ?? 0);
    },
    async finish(
      id: string,
      changes: Partial<Incident>,
      audit: typeof auditEvents.$inferInsert,
    ) {
      await db.transaction(async (tx) => {
        const rows = await tx
          .update(incidents)
          .set(changes)
          .where(
            and(
              scope,
              eq(incidents.id, id),
              eq(incidents.status, "processing"),
            ),
          )
          .returning({ id: incidents.id });
        if (rows.length) await tx.insert(auditEvents).values(audit);
      });
    },
    async cleanup() {
      await db
        .update(incidents)
        .set({ evidence: null, evidenceUntil: null })
        .where(and(scope, lte(incidents.evidenceUntil, new Date())));
      await db
        .update(incidents)
        .set({ status: "uncertain" })
        .where(
          and(
            scope,
            eq(incidents.status, "processing"),
            lte(incidents.createdAt, new Date(Date.now() - 900_000)),
          ),
        );
    },
    async history(
      filter: {
        user?: string | undefined;
        channel?: string | undefined;
        category?: string | undefined;
        severity?: number | undefined;
        action?: string | undefined;
        review?: string | undefined;
        after?: Date | undefined;
        before?: Date | undefined;
        id?: string | undefined;
        page?: number | undefined;
      },
      evidence = false,
    ) {
      const query = db
        .select({
          id: incidents.id,
          userId: incidents.userId,
          channelId: incidents.channelId,
          matches: incidents.matches,
          severity: incidents.severity,
          action: incidents.action,
          status: incidents.status,
          review: incidents.review,
          caseNumber: incidents.caseNumber,
          createdAt: incidents.createdAt,
          point: incidents.point,
          evidence: evidence
            ? sql<
                string | null
              >`case when ${incidents.evidenceUntil} > now() then ${incidents.evidence} end`
            : sql<null>`null`,
        })
        .from(incidents)
        .where(
          and(
            scope,
            filter.user ? eq(incidents.userId, filter.user) : undefined,
            filter.channel
              ? eq(incidents.channelId, filter.channel)
              : undefined,
            filter.id ? eq(incidents.id, filter.id) : undefined,
            filter.category
              ? sql`${incidents.matches} @> ${JSON.stringify([{ category: filter.category }])}::jsonb`
              : undefined,
            filter.severity
              ? eq(incidents.severity, filter.severity)
              : undefined,
            filter.action
              ? sql`${incidents.action} = ${filter.action}`
              : undefined,
            filter.review ? eq(incidents.review, filter.review) : undefined,
            filter.after ? gte(incidents.createdAt, filter.after) : undefined,
            filter.before ? lte(incidents.createdAt, filter.before) : undefined,
          ),
        )
        .orderBy(desc(incidents.createdAt), desc(incidents.id))
        .limit(5)
        .offset((filter.page ?? 0) * 5);
      return query;
    },
    async review(
      id: string,
      decision: "confirmed" | "false-positive",
      point: boolean,
      actorId: string,
      note: string,
    ) {
      return db.transaction(async (tx) => {
        await tx
          .select({ revision: autoPolicies.revision })
          .from(autoPolicies)
          .where(policyScope)
          .for("update");
        const [before] = await tx
          .select({ point: incidents.point, review: incidents.review })
          .from(incidents)
          .where(and(scope, eq(incidents.id, id)))
          .for("update");
        if (!before || (decision === "false-positive" && point)) return false;
        await tx
          .update(incidents)
          .set({ review: decision, point })
          .where(and(scope, eq(incidents.id, id)));
        await tx.insert(auditEvents).values({
          guildId,
          actorId,
          category: "automod-config-logs",
          action: "automod.review",
          outcome: decision,
          referenceId: id,
          reason: note,
          state: {
            previousReview: before.review,
            previousPoint: before.point,
            point,
          },
        });
        return true;
      });
    },
    async stats() {
      const recent = and(
        scope,
        gte(incidents.createdAt, new Date(Date.now() - 30 * day)),
      );
      const today = sql`${incidents.createdAt} >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'`;
      const category = sql<string>`matched.value ->> 'category'`;
      const topChannels = db
        .select({ id: incidents.channelId, count: count() })
        .from(incidents)
        .where(recent)
        .groupBy(incidents.channelId)
        .orderBy(desc(count()))
        .limit(5);
      const topRules = db
        .select({ category, count: count() })
        .from(incidents)
        .crossJoin(
          sql`lateral jsonb_array_elements(${incidents.matches}) as matched(value)`,
        )
        .where(recent)
        .groupBy(category)
        .orderBy(desc(count()))
        .limit(5);
      const [totals] = await db
        .select({
          today: sql<number>`count(*) filter (where ${today})::int`,
          week: sql<number>`count(*) filter (where ${incidents.createdAt} >= now() - interval '7 days')::int`,
          month: sql<number>`count(*)::int`,
          deleted: sql<number>`count(*) filter (where ${incidents.deleted})::int`,
          warned: sql<number>`count(*) filter (where ${incidents.warned})::int`,
          timedOut: sql<number>`count(*) filter (where ${incidents.timedOut})::int`,
          deletedToday: sql<number>`count(*) filter (where ${today} and ${incidents.deleted})::int`,
          warnedToday: sql<number>`count(*) filter (where ${today} and ${incidents.warned})::int`,
          timedOutToday: sql<number>`count(*) filter (where ${today} and ${incidents.timedOut})::int`,
          falsePositive: sql<number>`count(*) filter (where ${incidents.review} = 'false-positive')::int`,
          failed: sql<number>`count(*) filter (where ${incidents.status} in ('failed', 'uncertain', 'partial'))::int`,
        })
        .from(incidents)
        .where(recent);
      const [channels, rules] = await Promise.all([topChannels, topRules]);
      return totals && { ...totals, channels, rules };
    },
  };
}
