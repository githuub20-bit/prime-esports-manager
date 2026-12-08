import { and, count, eq, gt, lte, sql } from "drizzle-orm";
import {
  webAuthRecords,
  type WebChallenge,
  type WebSession,
} from "../db/web-auth.js";
import type { ManagementStore } from "./store.js";

export function createWebAuthStore(db: ManagementStore["db"]) {
  const { key, kind, value, expiresAt } = webAuthRecords;
  function scope(record: string, type: "session" | "challenge") {
    return and(eq(key, record), eq(kind, type));
  }
  async function add(
    record: string,
    type: "session" | "challenge",
    data: WebSession | WebChallenge,
    duration: number,
    cap: number,
  ) {
    return db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(153722,${type === "session" ? 1 : 2})`,
      );
      await tx
        .delete(webAuthRecords)
        .where(and(eq(kind, type), lte(expiresAt, sql`now()`)));
      const [live] = await tx
        .select({ total: count() })
        .from(webAuthRecords)
        .where(eq(kind, type));
      if (!live || live.total >= cap) return false;
      const rows = await tx
        .insert(webAuthRecords)
        .values({
          key: record,
          kind: type,
          value: data,
          expiresAt: new Date(Date.now() + duration),
        })
        .onConflictDoNothing()
        .returning({ key });
      return rows.length === 1;
    });
  }
  return {
    sessions: {
      async get(record: string) {
        const [row] = await db
          .select({ value })
          .from(webAuthRecords)
          .where(and(scope(record, "session"), gt(expiresAt, sql`now()`)))
          .limit(1);
        return row?.value && "id" in row.value ? row.value : undefined;
      },
      async remove(record: string) {
        await db.delete(webAuthRecords).where(scope(record, "session"));
      },
      add: (record: string, data: WebSession, duration: number, cap: number) =>
        add(record, "session", data, duration, cap),
    },
    challenges: {
      async consume(record: string, binding: string) {
        const [row] = await db
          .delete(webAuthRecords)
          .where(
            and(
              scope(record, "challenge"),
              gt(expiresAt, sql`now()`),
              sql`${value}->>'binding' = ${binding}`,
            ),
          )
          .returning({ value });
        return row?.value && "verifier" in row.value ? row.value : undefined;
      },
      add: (
        record: string,
        data: WebChallenge,
        duration: number,
        cap: number,
      ) => add(record, "challenge", data, duration, cap),
    },
  };
}
