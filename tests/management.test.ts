import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import {
  ChannelType,
  Collection,
  PermissionFlagsBits as P,
  PermissionsBitField,
  type Guild,
  type GuildMember,
  type ButtonInteraction,
  type Role,
} from "discord.js";
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import {
  assignments,
  auditEvents,
  logDestinations,
  rolePolicies,
} from "../src/db/management.js";
import { createLogger } from "../src/logger.js";
import { createAudit } from "../src/management/audit.js";
import { managementCommands } from "../src/management/commands.js";
import {
  parseDuration,
  temporaryMaximum,
  timeoutMaximum,
} from "../src/management/duration.js";
import {
  createModeration,
  sendMessagesState,
} from "../src/management/moderation.js";
import { permitted, safeRole } from "../src/management/policy.js";
import { createRoles } from "../src/management/roles.js";
import { createManagement } from "../src/management/service.js";
import { expandedPanel } from "../src/management/panel.js";
import { createManagementStore } from "../src/management/store.js";
import { wording } from "../src/management/text.js";

const logger = createLogger("silent");
const guildId = "100000000000000002";
const actorId = "100000000000000003";
const userId = "100000000000000004";
const roleId = "100000000000000005";
const botId = "100000000000000006";
const channelId = "100000000000000007";
const otherGuild = "100000000000000008";

describe("management policy and command definitions", () => {
  it("denies unknown staff, checks individual capabilities, and applies explicit denies", () => {
    expect(permitted(false, false, new Set(), [], "roles.write")).toBe(false);
    const ids = new Set([roleId, "blocked"]);
    const policy = { roleId, capability: "roles.write", allowed: true };
    expect(permitted(false, false, ids, [policy], "roles.write")).toBe(true);
    expect(permitted(false, false, ids, [policy], "moderation.member")).toBe(
      false,
    );
    expect(permitted(false, false, ids, [policy], "configure")).toBe(false);
    expect(permitted(false, true, ids, [policy], "configure")).toBe(true);
    expect(
      permitted(
        false,
        true,
        ids,
        [policy, { ...policy, roleId: "blocked", allowed: false }],
        "roles.write",
      ),
    ).toBe(false);
    expect(permitted(true, false, new Set(), [], "configure")).toBe(true);
  });
  it("rejects managed, privileged, protected and non-allowlisted roles", () => {
    const role = {
      id: roleId,
      guild: { id: guildId },
      managed: false,
      permissions: new PermissionsBitField(),
    } as Role;
    expect(safeRole(role, true, false)).toBe(true);
    expect(safeRole(role, false, false)).toBe(false);
    expect(safeRole(role, true, true)).toBe(false);
    expect(safeRole({ ...role, managed: true } as Role, true, false)).toBe(
      false,
    );
    expect(
      safeRole(
        {
          ...role,
          permissions: new PermissionsBitField(P.ManageRoles),
        } as Role,
        true,
        false,
      ),
    ).toBe(false);
  });
  it.each([
    ["30m", 1800],
    ["2h", 7200],
    ["1d", 86400],
    ["7d", 604800],
    ["2w", 1209600],
    ["1d12h", 129600],
  ])("accepts %s", (input, seconds) =>
    expect(parseDuration(input, temporaryMaximum)).toBe(seconds),
  );
  it.each(["-1h", "0h", "0", "1h1d", "1h2h", "0.5h", "1s", "9999999w", "29d"])(
    "rejects %s for native timeouts",
    (input) => expect(parseDuration(input, timeoutMaximum)).toBeNull(),
  );
  it("registers every role and moderation command with English and Russian descriptions", () => {
    const definitions = managementCommands.map((command) => command.toJSON());
    expect(definitions.map((command) => command.name)).toEqual([
      "role",
      "config",
      "warn",
      "warnings",
      "timeout",
      "untimeout",
      "kick",
      "ban",
      "unban",
      "purge",
      "slowmode",
      "lock",
      "unlock",
      "history",
      "case",
    ]);
    expect(definitions[0]?.options?.map((option) => option.name)).toEqual([
      "add",
      "remove",
      "info",
      "list",
      "history",
      "temp",
      "extend",
      "shorten",
      "cancel",
      "active",
      "temporary",
    ]);
    expect(
      definitions.every((command) => command.description_localizations?.ru),
    ).toBe(true);
    expect(wording("en", "confirm")).not.toBe(wording("ru", "confirm"));
  });
});

describe("management with migrated in-process PostgreSQL", () => {
  const postgres = new PGlite();
  const db = drizzle(postgres);
  const store = createManagementStore(db as unknown as NodePgDatabase);
  const op = (interactionId: string) => ({
    guildId,
    actorId,
    targetId: userId,
    interactionId,
    kind: "ban",
    reason: "test fixture",
    status: "pending",
    expiresAt: new Date(Date.now() + 60000),
  });

  beforeAll(async () => {
    const root = new URL("../drizzle", import.meta.url);
    await migrate(db, { migrationsFolder: fileURLToPath(root) });
    await store.initialize(guildId);
    await store.initialize(otherGuild);
  }, 15000);
  afterAll(() => postgres.close());

  it("returns filtered temporary history only to the authorized page owner", async () => {
    const [expired] = await db
      .insert(assignments)
      .values({
        guildId,
        userId,
        roleId,
        actorId,
        reason: "history fixture",
        status: "expired",
        expiresAt: new Date(0),
      })
      .returning();
    const guild = {
      id: guildId,
      ownerId: actorId,
      members: { fetch: vi.fn().mockResolvedValue({ id: actorId }) },
    };
    const member = {
      id: actorId,
      permissions: new PermissionsBitField(),
      roles: { cache: new Collection() },
    };
    guild.members.fetch.mockResolvedValue(member);
    const editReply = vi.fn();
    const interaction = {
      guild,
      guildId,
      user: { id: actorId },
      customId: [
        "prime",
        "page",
        "temporary",
        [userId, roleId, "1"].join(","),
        0,
        actorId,
      ].join(":"),
      deferred: true,
      editReply,
    } as unknown as ButtonInteraction;
    await createManagement(store, logger).button(interaction, "en");
    expect(
      editReply.mock.calls[0]?.[0].embeds[0].toJSON().description,
    ).toContain(expired?.id);
  });

  it("allocates guild-scoped case numbers and atomically claims owner-bound confirmations", async () => {
    const first = (await store.createOperation(op("first"), true))!;
    const second = (await store.createOperation(op("second"), true))!;
    const other = (await store.createOperation(
      { ...op("first"), guildId: otherGuild },
      true,
    ))!;
    expect([first.caseNumber, second.caseNumber, other.caseNumber]).toEqual([
      1n,
      2n,
      1n,
    ]);
    expect(await store.createOperation(op("first"), true)).toBeUndefined();
    expect(await store.findOperation(otherGuild, first.id)).toBeUndefined();
    expect(
      await store.claimConfirmation(guildId, first.id, userId),
    ).toBeUndefined();
    expect(
      await store.claimConfirmation(otherGuild, first.id, actorId),
    ).toBeUndefined();
    const claims = await Promise.all([
      store.claimConfirmation(guildId, first.id, actorId),
      store.claimConfirmation(guildId, first.id, actorId),
    ]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    const stale = (await store.createOperation(
      { ...op("stale"), expiresAt: new Date(0) },
      true,
    ))!;
    expect(
      await store.claimConfirmation(guildId, stale.id, actorId),
    ).toBeUndefined();
    await store.recover(guildId);
    expect((await store.findOperation(guildId, stale.id))?.status).toBe(
      "expired",
    );
  });

  it("reserves one assignment and allows only one concurrent expiration claim", async () => {
    const row = {
      guildId,
      userId,
      roleId,
      actorId,
      reason: "temporary fixture",
      status: "active",
      expiresAt: new Date(0),
    };
    const original = (await store.reserveTemporary(row))!;
    expect(await store.reserveTemporary(row)).toBeUndefined();
    expect(await store.due(otherGuild, new Date())).toEqual([]);
    expect(
      (await store.due(guildId, new Date())).some(
        (item) => item.id === original.id,
      ),
    ).toBe(true);
    const claims = await Promise.all([
      store.updateTemporary(guildId, original.id, "active", {
        status: "processing",
      }),
      store.updateTemporary(guildId, original.id, "active", {
        status: "processing",
      }),
    ]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    await db
      .update(assignments)
      .set({ updatedAt: new Date(0) })
      .where(eq(assignments.id, original.id));
    expect(
      (await store.recover(guildId)).find((item) => item.id === original.id)
        ?.status,
    ).toBe("processing");
    expect(await store.reserveTemporary(row)).toBeUndefined();
  });

  it("revalidates confirmations and never repeats a failed Discord side effect", async () => {
    const banned = vi
      .fn()
      .mockRejectedValue(new Error("Discord transport fixture"));
    const guild = {
      id: guildId,
      ownerId: actorId,
      client: { user: { id: botId } },
      roles: { fetch: vi.fn() },
      members: {
        fetch: vi.fn(async ({ user }: { user: string }) => ({
          id: user,
          guild,
          permissions: new PermissionsBitField(
            user === userId ? 0n : P.BanMembers,
          ),
          roles: {
            highest: { comparePositionTo: () => 1 },
            cache: new Collection(),
          },
          bannable: true,
          ban: banned,
        })),
      },
    } as unknown as Guild;
    const pending = (await store.createOperation(
      { ...op("discord-error"), subject: "member:" + userId },
      true,
    ))!;
    const editReply = vi.fn();
    const input = {
      id: "button-fixture",
      guildId,
      guild,
      customId: "prime:confirm:" + pending.id,
      deferred: true,
      editReply,
      user: { id: actorId },
    } as unknown as ButtonInteraction;
    const service = createManagement(store, logger);
    await expect(service.button(input, "en")).rejects.toThrow(
      "Discord transport fixture",
    );
    expect((await store.findOperation(guildId, pending.id))?.status).toBe(
      "uncertain",
    );
    await service.button(input, "ru");
    expect(editReply).toHaveBeenCalledWith(
      expect.objectContaining({
        content: wording("ru", "confirmationInvalid"),
      }),
    );
    expect(banned).toHaveBeenCalledOnce();
  });

  it("serializes all panel sections and opens a localized staff case modal", async () => {
    const nav = expandedPanel("ru", "moderate", {
      gateway: true,
      database: true,
    }).components;
    expect(nav[0]?.toJSON().components[0]).toMatchObject({
      options: expect.arrayContaining([
        expect.objectContaining({ value: "role" }),
        expect.objectContaining({ value: "staff" }),
        expect.objectContaining({ value: "status" }),
      ]),
    });
    const showModal = vi.fn();
    const guild = { id: guildId, ownerId: actorId } as Guild;
    const input = {
      guild,
      guildId,
      member: { roles: [] },
      memberPermissions: new PermissionsBitField(),
      user: { id: actorId },
      showModal,
    } as unknown as ButtonInteraction;
    await createManagement(store, logger).openCaseModal(input, "ru");
    expect(showModal.mock.calls[0]?.[0].toJSON()).toMatchObject({
      custom_id: "prime:management:case-submit",
      title: wording("ru", "caseLookup"),
    });
  });

  it("keeps audit records when Discord delivery fails", async () => {
    await db
      .insert(logDestinations)
      .values({ guildId, category: "system-logs", channelId });
    const send = vi.fn().mockRejectedValue(new Error("Discord fixture"));
    const guild = {
      id: guildId,
      members: { me: {} },
      channels: {
        fetch: vi.fn().mockResolvedValue({
          isTextBased: () => true,
          isSendable: () => true,
          permissionsFor: () => ({ has: () => true }),
          send,
        }),
      },
    } as unknown as Guild;
    const event = await createAudit(store, logger)(guild, {
      actorId,
      category: "system-logs",
      action: "test",
      outcome: "successful",
    });
    expect(send).toHaveBeenCalledOnce();
    const [row] = await db
      .select()
      .from(auditEvents)
      .where(
        and(eq(auditEvents.id, event.id), eq(auditEvents.guildId, guildId)),
      );
    expect(row?.delivery).toBe("failed");
    expect(row?.outcome).toBe("successful");
  });

  it("adds, extends and cancels a temporary role and protects pre-existing roles", async () => {
    const testRole = "100000000000000015";
    const shared = { id: guildId, ownerId: actorId };
    const rank = (id: string, position: number) => ({
      id,
      guild: shared,
      managed: false,
      permissions: new PermissionsBitField(),
      position,
      comparePositionTo: (other: { position: number }) =>
        position - other.position,
    });
    const role = rank(testRole, 2);
    const held = new Collection<string, ReturnType<typeof rank>>();
    const add = vi.fn(async () => {
      held.set(role.id, role);
    });
    const remove = vi.fn(async () => {
      held.delete(role.id);
    });
    const buildMember = (
      id: string,
      position: number,
      permissions: bigint,
    ) => ({
      id,
      guild: shared,
      permissions: new PermissionsBitField(permissions),
      roles: {
        highest: rank("rank" + position, position),
        cache: id === userId ? held : new Collection(),
        add,
        remove,
      },
    });
    const actor = buildMember(actorId, 10, P.ManageRoles);
    const target = buildMember(userId, 1, 0n);
    const bot = buildMember(botId, 20, P.ManageRoles | P.ViewAuditLog);
    const auditEntry = vi.fn();
    const guild = Object.assign(shared, {
      client: { user: { id: botId } },
      members: {
        fetch: vi.fn(async ({ user }: { user: string }) =>
          user === botId ? bot : target,
        ),
      },
      channels: { fetch: vi.fn(async () => new Collection()) },
      roles: {
        fetch: vi.fn(async (id?: string) => (id ? role : new Collection())),
      },
      fetchAuditLogs: vi.fn(async () => ({
        entries: new Collection([["1", auditEntry()]]),
      })),
    }) as unknown as Guild;
    await db.insert(rolePolicies).values({
      guildId,
      roleId: testRole,
      assignable: true,
      protected: false,
    });
    const policy = await store.policies(guildId);
    const service = createRoles(store, vi.fn(), logger);
    const opRow = (await store.createOperation({
      ...op("temporary"),
      kind: "temp",
      status: "running",
      data: { duration: 3600 },
    }))!;
    held.set(role.id, role);
    await expect(
      service.assign(
        guild,
        actor as unknown as GuildMember,
        opRow,
        testRole,
        policy,
      ),
    ).rejects.toThrow("conflict");
    expect(add).not.toHaveBeenCalled();
    held.clear();
    const first = (await service.assign(
      guild,
      actor as unknown as GuildMember,
      opRow,
      testRole,
      policy,
    ))!;
    expect(first.status).toBe("active");
    const [persisted] = await store.temporary(guildId, [
      eq(assignments.id, first.id),
    ]);
    expect(persisted?.status).toBe("active");
    await expect(
      service.assign(
        guild,
        actor as unknown as GuildMember,
        opRow,
        testRole,
        policy,
      ),
    ).rejects.toThrow("conflict");
    const extended = await service.change(
      guild,
      actor as unknown as GuildMember,
      { ...opRow, kind: "extend", data: { duration: 1800 } },
      first.id,
      policy,
      "en",
    );
    expect(extended.expiresAt.getTime()).toBe(
      first.expiresAt.getTime() + 1800000,
    );
    auditEntry.mockReturnValue({
      targetId: userId,
      executorId: botId,
      reason: "Prime temporary assignment " + first.id,
      changes: [{ key: "$add", new: [{ id: testRole }] }],
    });
    expect(
      (
        await service.change(
          guild,
          actor as unknown as GuildMember,
          { ...opRow, kind: "cancel" },
          first.id,
          policy,
          "en",
        )
      ).status,
    ).toBe("revoked");
    expect(remove).toHaveBeenCalledOnce();

    const overdue = (await service.assign(
      guild,
      actor as unknown as GuildMember,
      opRow,
      testRole,
      policy,
    ))!;
    await db
      .update(assignments)
      .set({ expiresAt: new Date(0) })
      .where(eq(assignments.id, overdue.id));
    auditEntry.mockReturnValue({
      targetId: userId,
      executorId: botId,
      reason: "Prime temporary assignment " + overdue.id,
      changes: [{ key: "$add", new: [{ id: testRole }] }],
    });
    const restarted = createRoles(store, vi.fn(), logger);
    await Promise.all([restarted.reconcile(guild), service.reconcile(guild)]);
    expect(remove).toHaveBeenCalledTimes(2);
    expect(
      (await store.temporary(guildId, [eq(assignments.id, overdue.id)]))[0]
        ?.status,
    ).toBe("expired");

    const replaced = (await service.assign(
      guild,
      actor as unknown as GuildMember,
      opRow,
      testRole,
      policy,
    ))!;
    await db
      .update(assignments)
      .set({ expiresAt: new Date(0) })
      .where(eq(assignments.id, replaced.id));
    auditEntry.mockReturnValue({
      targetId: userId,
      executorId: actorId,
      reason: "Manual permanent grant",
      changes: [{ key: "$add", new: [{ id: testRole }] }],
    });
    await restarted.reconcile(guild);
    expect(remove).toHaveBeenCalledTimes(2);
    expect(held.has(testRole)).toBe(true);
    expect(
      (await store.temporary(guildId, [eq(assignments.id, replaced.id)]))[0]
        ?.status,
    ).toBe("uncertain");
  });

  it("keeps the operation running if the completion audit transaction fails", async () => {
    const operation = (await store.createOperation({
      ...op("rollback"),
      status: "running",
    }))!;
    const event = {
      guildId: "missing-guild",
      actorId,
      action: "rollback",
      outcome: "successful",
      category: "command-logs",
    };
    await expect(
      store.completeOperation(
        guildId,
        operation.id,
        { status: "successful" },
        event,
      ),
    ).rejects.toThrow();
    expect((await store.findOperation(guildId, operation.id))?.status).toBe(
      "running",
    );
    const updated = await store.completeOperation(
      guildId,
      operation.id,
      { status: "successful" },
      { ...event, guildId },
    );
    expect(updated.audit.outcome).toBe("successful");
    expect(updated.operation.status).toBe("successful");
  });

  it("grants restricted runtime access without deletion, DDL or audit content updates", async () => {
    await postgres.exec("create role prime_bot");
    await postgres.exec(
      await readFile(
        new URL("../drizzle/grant-prime-bot.sql", import.meta.url),
        "utf8",
      ),
    );
    const result = await postgres.query(`select
      has_schema_privilege('prime_bot', 'prime_manager', 'usage') as use_schema,
      has_schema_privilege('prime_bot', 'prime_manager', 'create') as create_schema,
      has_table_privilege('prime_bot', 'prime_manager.audit_events', 'delete') as delete_audit,
      has_column_privilege('prime_bot', 'prime_manager.audit_events', 'delivery', 'update') as update_delivery,
      has_column_privilege('prime_bot', 'prime_manager.audit_events', 'reason', 'update') as update_reason`);
    expect(result.rows).toEqual([
      {
        use_schema: true,
        create_schema: false,
        delete_audit: false,
        update_delivery: true,
        update_reason: false,
      },
    ]);
  });

  it("preserves unrelated overwrite bits and refuses to undo a changed lock", async () => {
    let overwrite = {
      allow: new PermissionsBitField(P.AttachFiles | P.SendMessages),
      deny: new PermissionsBitField(),
    };
    const edit = vi.fn(
      async (_role: unknown, update: { SendMessages: boolean | null }) => {
        overwrite = {
          allow: new PermissionsBitField(
            P.AttachFiles | (update.SendMessages ? P.SendMessages : 0n),
          ),
          deny: new PermissionsBitField(
            update.SendMessages === false ? P.SendMessages : 0n,
          ),
        };
      },
    );
    const channel = {
      id: channelId,
      guildId,
      type: ChannelType.GuildText,
      isTextBased: () => true,
      permissionsFor: () => ({ has: () => true }),
      permissionOverwrites: {
        cache: { get: () => overwrite },
        edit,
        delete: vi.fn(),
      },
    };
    const guild = {
      id: guildId,
      client: { user: { id: botId } },
      members: { fetch: vi.fn().mockResolvedValue({}) },
      channels: { fetch: vi.fn().mockResolvedValue(channel) },
      roles: { everyone: { id: guildId } },
    } as unknown as Guild;
    const moderator = createModeration(store);
    const lock = (await store.createOperation({
      ...op("lock"),
      kind: "lock",
      targetId: channelId,
      status: "running",
    }))!;
    const saved = await moderator.execute(
      guild,
      {} as GuildMember,
      lock,
      new Set(),
    );
    await store.updateOperation(guildId, lock.id, "running", {
      status: "successful",
      data: saved.data,
    });
    expect(sendMessagesState(overwrite)).toBe(false);
    const unlock = (await store.createOperation({
      ...op("unlock"),
      kind: "unlock",
      targetId: channelId,
      status: "running",
    }))!;
    overwrite.deny.remove(P.SendMessages);
    await expect(
      moderator.execute(guild, {} as GuildMember, unlock, new Set()),
    ).rejects.toThrow("conflict");
    overwrite.deny.add(P.SendMessages);
    await moderator.execute(guild, {} as GuildMember, unlock, new Set());
    expect(sendMessagesState(overwrite)).toBe(true);
    expect(overwrite.allow.has(P.AttachFiles)).toBe(true);
    expect(edit).toHaveBeenCalledTimes(2);
  });
});
