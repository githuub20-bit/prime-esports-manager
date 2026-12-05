import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  Collection,
  PermissionFlagsBits as P,
  PermissionsBitField,
  type Guild,
  type GuildMember,
} from "discord.js";
import type { Request, Response } from "express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createManagementStore } from "../src/management/store.js";
import { staffPolicies } from "../src/db/management.js";
import {
  registrationStore,
  normalizeNickname,
} from "../src/verification/registration-store.js";
import { createRegistration } from "../src/verification/registration.js";
import { createRegistrationHttp } from "../src/verification/registration-http.js";
import { registrationLabel } from "../src/verification/registration-panel.js";

const id = (n: number) => String(880000000000000000n + BigInt(n));
const guildId = id(1),
  owner = id(2),
  bot = id(3),
  roleId = id(4),
  moderator = id(5);
const digest = (value: string) =>
  createHash("sha256").update(value).digest("base64url");
function response() {
  const res = {
    body: "",
    statusCode: 0,
    set() {
      return this;
    },
    status(status: number) {
      this.statusCode = status;
      return this;
    },
    type() {
      return this;
    },
    send(body: string) {
      this.body = body;
      return this;
    },
  };
  return { res, cast: res as unknown as Response };
}

describe("automatic verification", () => {
  const pg = new PGlite();
  const db = drizzle(pg);
  const store = createManagementStore(db as unknown as NodePgDatabase);
  const repo = registrationStore(store, guildId);
  beforeAll(async () => {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
    });
    await pg.exec("create role prime_bot");
    await pg.exec(
      await readFile(
        new URL("../drizzle/grant-prime-bot.sql", import.meta.url),
        "utf8",
      ),
    );
  }, 20_000);
  afterAll(() => pg.close());

  async function ticket(user: string) {
    expect(
      await repo.begin(user, "oauth:" + user, new Date(Date.now() + 60000)),
    ).toBe(true);
    expect(await repo.claimOAuth("oauth:" + user)).toBeDefined();
    const key = "form:" + user;
    expect(
      await repo.proofTicket(
        "oauth:" + user,
        key,
        new Date(Date.now() + 60000),
      ),
    ).toBeDefined();
    return key;
  }
  const proof = (nickname: string) => ({
    nickname,
    source: "self_reported" as const,
  });
  const actor = { guildId, userId: owner };

  function fixture(user: string) {
    const role = {
      id: roleId,
      managed: false,
      permissions: new PermissionsBitField(0n),
    };
    const roles = new Collection<string, typeof role>();
    const target = {
      id: user,
      user: { id: user, username: "player", bot: false },
      joinedAt: new Date(),
      nickname: null as string | null,
      manageable: true,
      isCommunicationDisabled: () => false,
      permissions: new PermissionsBitField(0n),
      send: vi.fn().mockResolvedValue({}),
      setNickname: vi.fn(async (value: string) => {
        target.nickname = value;
      }),
      roles: {
        highest: { comparePositionTo: (): number => 0 },
        cache: roles,
        add: vi.fn(async () => {
          roles.set(roleId, role);
        }),
        remove: vi.fn(async () => {
          roles.delete(roleId);
        }),
      },
    };
    const staffRole = id(6);
    const guild = {
      id: guildId,
      ownerId: owner,
      client: { user: { id: bot } },
      roles: { fetch: vi.fn().mockResolvedValue(role) },
      members: {
        me: {
          id: bot,
          permissions: new PermissionsBitField([
            P.ManageRoles,
            P.ManageNicknames,
          ]),
          roles: { highest: { comparePositionTo: (): number => 1 } },
        },
        fetch: vi.fn(async ({ user: requested }: { user: string }) =>
          requested === owner || requested === moderator
            ? {
                id: requested,
                permissions: new PermissionsBitField(0n),
                roles: {
                  cache: new Collection([[staffRole, {}]]),
                  highest: { comparePositionTo: (): number => 1 },
                },
              }
            : requested === user
              ? target
              : null,
        ),
      },
    } as unknown as Guild;
    Object.assign(role, { guild });
    Object.assign(target, { guild, client: guild.client });
    const service = createRegistration(
      store,
      guildId,
      async () => ({ verified: roleId }),
      async () => "az",
      () => undefined,
    );
    return { target, guild, service, staffRole };
  }
  it("validates the official registration character set and localized panel names", () => {
    expect(normalizeNickname("BrUCe-._")).toBe("bruce-._");
    for (const value of [
      "_Bruce",
      " Брюс",
      "A B",
      "ss",
      "abc😺",
      "1234567890123456",
    ])
      expect(normalizeNickname(value)).toBeUndefined();
    expect(registrationLabel("az", "title")).toBe("Qeydiyyatın idarə edilməsi");
    expect(registrationLabel("ru", "search")).toBe("Поиск игрока");
    expect(registrationLabel("en", "title")).toBe("Verification Management");
  });
  it("atomically rejects simultaneous case-insensitive nickname reservations and ticket replay", async () => {
    const a = id(11),
      b = id(12);
    const keyA = await ticket(a),
      keyB = await ticket(b);
    const results = await Promise.all([
      repo.register(keyA, { userId: a }, proof("Bruce"), new Date()),
      repo.register(keyB, { userId: b }, proof("BRUCE"), new Date()),
    ]);
    expect(results.sort()).toEqual(["created", "taken"]);
    expect(
      await repo.register(keyA, { userId: a }, proof("Again"), new Date()),
    ).toBe("expired");
    expect((await repo.list(0, "bruce"))[0]?.nickname).toMatch(/^bruce$/i);
    expect((await repo.stats()).duplicate).toBe(1);
  });
  it("persists registrations and rejects a second nickname for the same Discord ID", async () => {
    const player = id(13);
    expect(
      await repo.register(
        await ticket(player),
        { userId: player },
        proof("Initial"),
        new Date(),
      ),
    ).toBe("created");
    expect(await registrationStore(store, guildId).get(player)).toMatchObject({
      nickname: "Initial",
      source: "self_reported",
    });
    await pg.exec(
      "update prime_manager.verification_sessions set created_at = now() - interval '1 minute' where user_id = '" +
        player +
        "'",
    );
    expect(
      await repo.register(
        await ticket(player),
        { userId: player },
        proof("Second"),
        new Date(),
      ),
    ).toBe("existing");
    expect((await repo.get(player))?.nickname).toBe("Initial");
  });
  it("rejects expired and mismatched OAuth, and consumes callback state once", async () => {
    const { guild, service } = fixture(id(20));
    const request = vi.fn<typeof fetch>(async (url) =>
      String(url).endsWith("/oauth2/token")
        ? Response.json({ access_token: "fixture", token_type: "Bearer" })
        : Response.json({ id: id(21) }),
    );
    const redirectUri = "https://example.test/verification/discord/callback";
    const web = createRegistrationHttp({
      clientId: id(22),
      guildId,
      redirectUri,
      secret: "fixture-secret",
      getGuild: () => guild,
      getLanguage: async () => "ru",
      service,
      request,
    });
    const link = new URL((await web.begin(guildId, id(20)))!);
    const query = {
      state: link.searchParams.get("state"),
      code: "authorization-fixture",
      iss: "https://discord.com",
    };
    const one = response();
    await web.callback({ query } as unknown as Request, one.cast, vi.fn());
    expect(one.res.statusCode).toBe(403);
    expect(one.res.body).toContain("Вы авторизовали другой аккаунт");
    const replay = response();
    await web.callback({ query } as unknown as Request, replay.cast, vi.fn());
    expect(replay.res.statusCode).toBe(400);
    expect(request).toHaveBeenCalledTimes(2);
    const expiredState = "I".repeat(43);
    await repo.begin(id(23), digest(expiredState), new Date(0));
    const expired = response();
    await web.callback(
      { query: { ...query, state: expiredState } } as unknown as Request,
      expired.cast,
      vi.fn(),
    );
    expect(expired.res.statusCode).toBe(400);
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("renders an authenticated nickname form and registers only on a same-origin confirmation", async () => {
    const player = id(25);
    const { guild, service, target } = fixture(player);
    const redirectUri = "https://example.test/verification/discord/callback";
    const request = vi.fn<typeof fetch>(async (url) =>
      String(url).endsWith("/oauth2/token")
        ? Response.json({ access_token: "fixture", token_type: "Bearer" })
        : Response.json({ id: player }),
    );
    const web = createRegistrationHttp({
      clientId: id(24),
      guildId,
      redirectUri,
      secret: "fixture-secret",
      getGuild: () => guild,
      getLanguage: async () => "az",
      service,
      request,
    });
    const link = new URL((await web.begin(guildId, player))!);
    const callback = response();
    await web.callback(
      {
        query: {
          state: link.searchParams.get("state"),
          code: "fixture",
          iss: "https://discord.com",
        },
      } as unknown as Request,
      callback.cast,
      vi.fn(),
    );
    const token = callback.res.body.match(
      /name="ticket" value="([A-Za-z0-9_-]+)"/,
    )?.[1];
    expect(token).toHaveLength(43);
    const submit = async (stage: string, origin: string) => {
      const out = response();
      await web.submit(
        {
          get: () => origin,
          body: { ticket: token, stage, nickname: "PlayerOne" },
        } as unknown as Request,
        out.cast,
        vi.fn(),
      );
      return out.res;
    };
    expect((await submit("preview", "https://example.test")).body).toContain(
      "Qeydiyyatı təsdiqlə",
    );
    expect(await repo.get(player)).toBeUndefined();
    expect((await submit("register", "https://other.test")).statusCode).toBe(
      403,
    );
    expect((await submit("register", "https://example.test")).body).toContain(
      "Qeydiyyat tamamlandı",
    );
    expect(target.setNickname).toHaveBeenCalledWith(
      "PlayerOne",
      expect.any(String),
    );
    expect(target.roles.add).toHaveBeenCalledOnce();
    expect((await submit("register", "https://example.test")).statusCode).toBe(
      400,
    );
    expect(target.send).toHaveBeenCalledOnce();
  });
  it("recovers nickname and role failures, preserves staff restrictions through a rejoin, and audits corrections", async () => {
    const player = id(30);
    const { service, target, guild, staffRole } = fixture(player);
    target.setNickname.mockRejectedValueOnce(new Error("nickname error"));
    target.roles.add.mockRejectedValueOnce(new Error("role error"));
    expect(
      await service.submit(guild, await ticket(player), player, "FirstName"),
    ).toBe("pending");
    const retry = async () => {
      await pg.exec(
        "update prime_manager.verification_registrations set retry_at = now() where user_id = '" +
          player +
          "'",
      );
      await service.worker(guild);
    };
    await retry();
    expect((await repo.get(player))?.status).toBe("pending");
    await retry();
    expect((await repo.get(player))?.status).toBe("verified");
    expect(target.setNickname).toHaveBeenCalledTimes(2);
    expect(target.roles.add).toHaveBeenCalledTimes(2);
    expect(target.send).toHaveBeenCalledOnce();
    const mod = { guildId, userId: moderator };
    await expect(
      service.prepare(
        guild,
        mod,
        player,
        "nickname",
        "Valid reason",
        "SecondName",
      ),
    ).rejects.toThrow("denied");
    await db.insert(staffPolicies).values({
      guildId,
      roleId: staffRole,
      capability: "verification.nickname",
      allowed: true,
    });
    const modDraft = await service.prepare(
      guild,
      mod,
      player,
      "nickname",
      "Valid reason",
      "SecondName",
    );
    await db.update(staffPolicies).set({ allowed: false });
    await expect(service.confirm(guild, mod, modDraft.token)).rejects.toThrow(
      "denied",
    );
    const collision = await service.prepare(
      guild,
      actor,
      player,
      "nickname",
      "Resolve player report",
      "bruce",
    );
    expect(await service.confirm(guild, actor, collision.token)).toBe("taken");
    const correction = await service.prepare(
      guild,
      actor,
      player,
      "nickname",
      "Corrected player nickname",
      "SecondName",
    );
    expect(await service.confirm(guild, actor, correction.token)).toBe("saved");
    expect(target.nickname).toBe("SecondName");
    const oldJoin = target.joinedAt;
    await service.departed(target as unknown as GuildMember);
    target.joinedAt = new Date(oldJoin.getTime() + 1000);
    target.roles.cache.clear();
    await service.rejoin(guild, target as unknown as GuildMember);
    expect(target.roles.cache.has(roleId)).toBe(true);
    const restrict = await service.prepare(
      guild,
      actor,
      player,
      "restrict",
      "Staff revoked access",
    );
    expect(await service.confirm(guild, actor, restrict.token)).toBe("saved");
    target.joinedAt = new Date(oldJoin.getTime() + 3000);
    await service.rejoin(guild, target as unknown as GuildMember);
    expect(target.roles.cache.has(roleId)).toBe(false);
    expect((await repo.get(player))?.status).toBe("restricted");
    const history = (await repo.events(0, player)).map((row) => row.action);
    expect(history).toEqual(
      expect.arrayContaining([
        "restrict",
        "nickname",
        "rejoin",
        "access-removed",
      ]),
    );
    expect((await repo.events(1, player)).map((row) => row.action)).toEqual(
      expect.arrayContaining(["nickname-failed", "role-failed"]),
    );
  });
  it("gives the runtime role no schema ownership or registration-history deletion", async () => {
    const result = await pg.query(
      "select has_schema_privilege('prime_bot','prime_manager','CREATE') as ddl, has_table_privilege('prime_bot','prime_manager.verification_history','DELETE') as history_delete",
    );
    expect(result.rows[0]).toEqual({ ddl: false, history_delete: false });
  });
  it("applies the standalone Supabase script to a local v0.10.0 database with the exact journal hash", async () => {
    const local = new PGlite();
    try {
      const files = readMigrationFiles({
        migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
      });
      const current = files.at(-1)!;
      await local.exec(
        "create role prime_bot; create schema drizzle; create table drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)",
      );
      for (const migration of files.slice(0, -1)) {
        await local.exec(migration.sql.join("\n"));
        await local.query(
          "insert into drizzle.__drizzle_migrations (hash,created_at) values ($1,$2)",
          [migration.hash, migration.folderMillis],
        );
      }
      const manual = await readFile(
        new URL(
          "../drizzle/manual/0006_verification_supabase.sql",
          import.meta.url,
        ),
        "utf8",
      );
      await local.exec(manual);
      const journal = await local.query(
        "select hash from drizzle.__drizzle_migrations order by created_at desc limit 1",
      );
      expect(journal.rows).toEqual([{ hash: current.hash }]);
      const grants = await local.query(
        "select has_table_privilege('prime_bot','prime_manager.verification_registrations','SELECT') as read, has_table_privilege('prime_bot','prime_manager.verification_history','DELETE') as delete",
      );
      expect(grants.rows).toEqual([{ read: true, delete: false }]);
    } finally {
      await local.close();
    }
  }, 20_000);
});
