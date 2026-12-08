import { and, count, desc, eq, gte, lte, ne, or, sql } from "drizzle-orm";
import {
  registrations,
  verificationHistory,
  verificationSessions,
  verificationSettings,
} from "../db/verification.js";
import { auditEvents, guildSettings } from "../db/management.js";
import type { ManagementStore } from "../management/store.js";
import { auditCorrelation } from "../management/audit-context.js";

export type Registration = typeof registrations.$inferSelect;
export interface RegistrationProof {
  nickname: string;
  source: "self_reported" | "official_prime_api";
  officialAccountId?: string;
}
export const normalizeNickname = (nickname: string) =>
  /^[A-Za-z0-9][A-Za-z0-9_.-]{2,14}$/.test(nickname)
    ? nickname.toLowerCase()
    : undefined;
const day = 86_400_000;

export function registrationStore(store: ManagementStore, guildId: string) {
  const db = store.db;
  const scope = eq(registrations.guildId, guildId);
  const sessions = eq(verificationSessions.guildId, guildId);
  const history = eq(verificationHistory.guildId, guildId);
  const user = (id: string) => and(scope, eq(registrations.userId, id));
  const ticket = (key: string, phase: string) =>
    and(
      sessions,
      eq(verificationSessions.key, key),
      eq(verificationSessions.phase, phase),
      sql`${verificationSessions.expiresAt} > now()`,
    );

  async function record(
    tx: Pick<typeof db, "insert">,
    userId: string,
    actorId: string,
    action: string,
    details: { before?: string; nickname?: string; reason?: string } = {},
  ) {
    await tx
      .insert(verificationHistory)
      .values({ guildId, userId, actorId, action, ...details });
    await tx.insert(auditEvents).values({
      guildId,
      actorId,
      targetId: userId,
      category: "registration-logs",
      action: "registration." + action,
      outcome: action.endsWith("failed") ? "failed" : "recorded",
      correlationId: auditCorrelation.getStore(),
      state: {
        registeredNickname: details.nickname ?? null,
        priorNickname: details.before ?? null,
      },
    });
  }
  // Serialization also protects against claiming a nickname while a reset or correction releases it.
  async function locked<T>(
    run: (
      tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    ) => Promise<T>,
  ) {
    await store.initialize(guildId);
    return db.transaction(async (tx) => {
      await tx
        .select({ id: guildSettings.guildId })
        .from(guildSettings)
        .where(eq(guildSettings.guildId, guildId))
        .for("update");
      return run(tx);
    });
  }
  async function enabled() {
    const [row] = await db
      .select()
      .from(verificationSettings)
      .where(eq(verificationSettings.guildId, guildId));
    return row?.enabled ?? true;
  }
  return {
    enabled,
    async setEnabled(value: boolean, actorId: string, reason: string) {
      return locked(async (tx) => {
        await tx
          .insert(verificationSettings)
          .values({ guildId, enabled: value })
          .onConflictDoUpdate({
            target: verificationSettings.guildId,
            set: { enabled: value },
          });
        await record(tx, actorId, actorId, "settings", {
          reason: (value ? "enabled: " : "disabled: ") + reason,
        });
      });
    },
    async begin(userId: string, key: string, expiresAt: Date) {
      await store.initialize(guildId);
      const rows = await db
        .insert(verificationSessions)
        .values({ guildId, userId, key, phase: "oauth", expiresAt })
        .onConflictDoUpdate({
          target: [verificationSessions.guildId, verificationSessions.userId],
          set: { key, phase: "oauth", expiresAt, createdAt: new Date() },
          setWhere: sql`${verificationSessions.createdAt} < now() - interval '20 seconds'`,
        })
        .returning({ key: verificationSessions.key });
      return rows.length > 0;
    },
    async claimOAuth(key: string) {
      const [row] = await db
        .update(verificationSessions)
        .set({ phase: "exchanging" })
        .where(ticket(key, "oauth"))
        .returning();
      return row;
    },
    async proofTicket(oauthKey: string, key: string, expiresAt: Date) {
      const [row] = await db
        .update(verificationSessions)
        .set({ key, phase: "form", expiresAt })
        .where(ticket(oauthKey, "exchanging"))
        .returning();
      return row;
    },
    async form(key: string) {
      const [row] = await db
        .select({ userId: verificationSessions.userId })
        .from(verificationSessions)
        .where(ticket(key, "form"));
      return row;
    },
    async register(
      key: string,
      identity: { userId: string; username?: string | null },
      proof: RegistrationProof,
      joinedAt: Date,
    ) {
      if (!normalizeNickname(proof.nickname)) return "invalid" as const;
      return locked(async (tx) => {
        const [setting] = await tx
          .select()
          .from(verificationSettings)
          .where(eq(verificationSettings.guildId, guildId));
        if (setting?.enabled === false) return "disabled" as const;
        const [claim] = await tx
          .update(verificationSessions)
          .set({ phase: "used" })
          .where(
            and(
              ticket(key, "form"),
              eq(verificationSessions.userId, identity.userId),
            ),
          )
          .returning();
        if (!claim) return "expired" as const;
        const [prior] = await tx
          .select()
          .from(registrations)
          .where(user(identity.userId));
        if (prior && (prior.status !== "reset" || prior.retryAt)) {
          await record(tx, identity.userId, identity.userId, "duplicate-user", {
            nickname: prior.nickname,
          });
          return "existing" as const;
        }
        const [collision] = await tx
          .select({ userId: registrations.userId })
          .from(registrations)
          .where(
            and(
              scope,
              ne(registrations.status, "reset"),
              or(
                sql`lower(${registrations.nickname} collate "C") = ${proof.nickname.toLowerCase()}`,
                proof.officialAccountId
                  ? eq(registrations.officialAccountId, proof.officialAccountId)
                  : undefined,
              ),
            ),
          );
        if (collision) {
          await record(
            tx,
            identity.userId,
            identity.userId,
            "duplicate-nickname",
            { nickname: proof.nickname },
          );
          return "taken" as const;
        }
        const values = {
          nickname: proof.nickname,
          username: identity.username ?? null,
          source: proof.source,
          officialAccountId: proof.officialAccountId ?? null,
          status: "pending",
          joinedAt,
          retryAt: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        await tx
          .insert(registrations)
          .values({ guildId, userId: identity.userId, ...values })
          .onConflictDoUpdate({
            target: [registrations.guildId, registrations.userId],
            set: values,
            setWhere: eq(registrations.status, "reset"),
          });
        await record(tx, identity.userId, identity.userId, "created", {
          nickname: proof.nickname,
        });
        return "created" as const;
      });
    },
    async get(id: string) {
      const [row] = await db.select().from(registrations).where(user(id));
      return row;
    },
    async duplicate(id: string, nickname: string) {
      await db.transaction((tx) =>
        record(tx, id, id, "duplicate-user", { nickname }),
      );
    },
    async staffChange(
      id: string,
      actorId: string,
      action: "nickname" | "restrict" | "recover" | "reset",
      reason: string,
      expected: Date,
      nickname?: string,
      sync = true,
    ) {
      if (action === "nickname" && (!nickname || !normalizeNickname(nickname)))
        return "invalid" as const;
      return locked(async (tx) => {
        const [row] = await tx.select().from(registrations).where(user(id));
        if (
          !row ||
          row.updatedAt.getTime() !== expected.getTime() ||
          row.status === "reset"
        )
          return "conflict" as const;
        if (nickname) {
          const [collision] = await tx
            .select({ id: registrations.userId })
            .from(registrations)
            .where(
              and(
                scope,
                ne(registrations.userId, id),
                ne(registrations.status, "reset"),
                sql`lower(${registrations.nickname} collate "C") = ${nickname.toLowerCase()}`,
              ),
            );
          if (collision) return "taken" as const;
        }
        const status =
          action === "restrict"
            ? "restricted"
            : action === "reset"
              ? "reset"
              : action === "recover"
                ? "pending"
                : row.status;
        const retryAt =
          action !== "nickname" ||
          status === "pending" ||
          (status === "verified" && sync)
            ? new Date()
            : row.retryAt;
        await tx
          .update(registrations)
          .set({
            nickname: nickname ?? row.nickname,
            status,
            retryAt,
            updatedAt: new Date(),
          })
          .where(user(id));
        await record(tx, id, actorId, action, {
          before: row.nickname,
          nickname: nickname ?? row.nickname,
          reason,
        });
        return "saved" as const;
      });
    },
    async update(
      row: Registration,
      patch: Partial<Registration>,
      actorId: string,
      action?: string,
    ) {
      return db.transaction(async (tx) => {
        const changed = await tx
          .update(registrations)
          .set({ ...patch, updatedAt: new Date() })
          .where(
            and(user(row.userId), eq(registrations.updatedAt, row.updatedAt)),
          )
          .returning();
        if (changed.length && action)
          await record(tx, row.userId, actorId, action, {
            nickname: row.nickname,
          });
        return changed[0];
      });
    },
    async due() {
      return db
        .select()
        .from(registrations)
        .where(and(scope, lte(registrations.retryAt, new Date())))
        .orderBy(registrations.retryAt)
        .limit(12);
    },
    async cleanup() {
      await db
        .delete(verificationSessions)
        .where(and(sessions, lte(verificationSessions.expiresAt, new Date())));
    },
    async list(
      page: number,
      query?: string,
      status?: "restricted" | "pending",
    ) {
      const filter = query
        ? or(
            eq(registrations.userId, query),
            sql`lower(${registrations.nickname}) = ${query.toLowerCase()}`,
            sql`lower(${registrations.username}) = ${query.toLowerCase()}`,
          )
        : undefined;
      return db
        .select()
        .from(registrations)
        .where(
          and(
            scope,
            ne(registrations.status, "reset"),
            filter,
            status ? eq(registrations.status, status) : undefined,
          ),
        )
        .orderBy(desc(registrations.createdAt), registrations.userId)
        .offset(page * 5)
        .limit(6);
    },
    async events(page: number, id?: string) {
      return db
        .select()
        .from(verificationHistory)
        .where(
          and(history, id ? eq(verificationHistory.userId, id) : undefined),
        )
        .orderBy(
          desc(verificationHistory.createdAt),
          desc(verificationHistory.id),
        )
        .offset(page * 5)
        .limit(6);
    },
    async stats() {
      const now = Date.now();
      const midnight = new Date(now);
      midnight.setUTCHours(0, 0, 0, 0);
      const [current] = await db
        .select({
          total: count(),
          verified: sql<number>`count(*) filter (where ${registrations.status} = 'verified' and ${registrations.joinedAt} is not null)::int`,
          pending: sql<number>`count(*) filter (where ${registrations.retryAt} is not null)::int`,
          restricted: sql<number>`count(*) filter (where ${registrations.status} = 'restricted')::int`,
        })
        .from(registrations)
        .where(and(scope, ne(registrations.status, "reset")));
      const [totals] = await db
        .select({
          today: sql<number>`count(*) filter (where ${verificationHistory.action} = 'created' and ${verificationHistory.createdAt} >= ${midnight.toISOString()}::timestamptz)::int`,
          week: sql<number>`count(*) filter (where ${verificationHistory.action} = 'created' and ${verificationHistory.createdAt} >= ${new Date(now - 7 * day).toISOString()}::timestamptz)::int`,
          month: sql<number>`count(*) filter (where ${verificationHistory.action} = 'created' and ${verificationHistory.createdAt} >= ${new Date(now - 30 * day).toISOString()}::timestamptz)::int`,
          duplicate: sql<number>`count(*) filter (where ${verificationHistory.action} in ('duplicate-user','duplicate-nickname'))::int`,
          corrections: sql<number>`count(*) filter (where ${verificationHistory.action} = 'nickname')::int`,
        })
        .from(verificationHistory)
        .where(history);
      return { ...current!, ...totals! };
    },
    async recentCount(id: string) {
      const [row] = await db
        .select({ amount: count() })
        .from(verificationHistory)
        .where(
          and(
            history,
            eq(verificationHistory.userId, id),
            eq(verificationHistory.action, "duplicate-nickname"),
            gte(
              verificationHistory.createdAt,
              new Date(Date.now() - 3_600_000),
            ),
          ),
        );
      return row?.amount ?? 0;
    },
  };
}
