import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { eq, and } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import {
  AuditLogEvent,
  ChannelType,
  ComponentType,
  Collection,
  DiscordAPIError,
  PermissionFlagsBits as P,
  PermissionsBitField,
  type Guild,
  type ButtonInteraction,
  type RoleSelectMenuInteraction,
  type UserSelectMenuInteraction,
  type ChatInputCommandInteraction,
  type StringSelectMenuInteraction,
  type ModalSubmitInteraction,
  type GuildMember,
} from "discord.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  catalogs,
  isLanguage,
  resolveLanguage,
  translate,
} from "../src/localization.js";
import { suite, languageIndex, t } from "../src/localization/suite.js";
import { managementCatalogAz, phrases } from "../src/management/text.js";
import { createLogger } from "../src/logger.js";
import { normalizeAudit } from "../src/logging/events.js";
import { createLogging } from "../src/logging/service.js";
import { selectedMember, selectedRole } from "../src/management/discord.js";
import { createManagerPanel } from "../src/panel/service.js";
import { createManagement } from "../src/management/service.js";
import {
  createNotifications,
  renderPlayerNotification,
} from "../src/management/notifications.js";
import { renderLog } from "../src/logging/render.js";
import { createManagementStore } from "../src/management/store.js";
import { createSessions, customId, panelViews } from "../src/panel/session.js";
import { panelLayout } from "../src/panel/presentation.js";
import {
  createEntrance,
  entranceMessage,
  validatePublicUrl,
} from "../src/verification/entrance.js";
import { entranceSettings, gatewayLogs } from "../src/db/suite.js";
import {
  auditEvents,
  logDestinations,
  rolePolicies,
} from "../src/db/management.js";
import { languagePreferences } from "../src/db/schema.js";
import { EmbedBuilder } from "discord.js";

const guildId = "100000000000000001";
const actorId = "100000000000000002";
const botId = "100000000000000003";
const roleId = "100000000000000004";
const testRoleId = "100000000000000005";
const entranceId = "100000000000000006";
const rulesId = "100000000000000007";
const verificationId = "100000000000000008";
const logId = "100000000000000009";
const otherId = "100000000000000010";
const logger = createLogger("silent");

describe("localized surface and sessions", () => {
  it("renders a departed target from the snapshot without borrowing the actor avatar", async () => {
    const fetch = vi.fn().mockResolvedValue(null);
    const guild = { id: guildId, members: { fetch } } as unknown as Guild;
    const avatar = "https://cdn.discordapp.com/avatars/test/avatar.png";
    const embed = (
      await renderLog(guild, "en", {
        category: "moderation-logs",
        action: "kick",
        outcome: "failed",
        actorId,
        targetId: otherId,
        createdAt: new Date(0),
        state: {
          targetUsername: "player",
          targetDisplayName: "Player",
          targetAvatar: avatar,
        },
      })
    ).toJSON();
    expect(embed.title).toMatch(/^Failed/);
    expect(embed.thumbnail?.url).toBe(avatar);
    expect(
      embed.fields?.some(({ value }) =>
        value.includes("Player · player · " + otherId),
      ),
    ).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    const missing = (
      await renderLog(
        {
          id: guildId,
          members: {
            fetch: vi.fn(async ({ user }) =>
              user === actorId
                ? {
                    id: actorId,
                    guild: { id: guildId },
                    displayAvatarURL: () => avatar,
                  }
                : null,
            ),
          },
        } as unknown as Guild,
        "en",
        {
          category: "moderation-logs",
          action: "ban",
          actorId,
          targetId: otherId,
          createdAt: new Date(0),
        },
      )
    ).toJSON();
    expect(missing.thumbnail).toBeUndefined();
  });
  it("has key parity and honors explicit AZ, EN and RU preferences", () => {
    const keys = Object.keys(catalogs.en).sort();
    expect(Object.keys(catalogs.az).sort()).toEqual(keys);
    expect(Object.keys(catalogs.ru).sort()).toEqual(keys);
    expect(Object.keys(managementCatalogAz).sort()).toEqual(
      Object.keys(phrases).sort(),
    );
    expect([...Object.keys(languageIndex)].sort()).toEqual(["az", "en", "ru"]);
    expect(
      Object.values(suite).every(
        (tuple) => tuple.length === 3 && tuple.every(Boolean),
      ),
    ).toBe(true);
    expect(resolveLanguage("az", "ru")).toBe("az");
    expect(resolveLanguage("en", "az-AZ")).toBe("en");
    expect(resolveLanguage(undefined, "az-AZ")).toBe("az");
    expect(resolveLanguage(undefined, "uk")).toBe("en");
    expect(isLanguage("az")).toBe(true);
    expect(translate("az", "languageSaved")).toContain("dəyişdirildi");
  });
  it("binds panels to owner and guild, invalidates old sessions, and expires drafts", () => {
    let time = 0;
    const sessions = createSessions(() => time);
    const older = sessions.open(guildId, actorId);
    const active = sessions.open(guildId, actorId);
    expect(sessions.get(older.id, guildId, actorId)).toBeUndefined();
    expect(sessions.get(active.id, otherId, actorId)).toBeUndefined();
    expect(sessions.get(active.id, guildId, botId)).toBeUndefined();
    const key = sessions.draft(active, "publish", actorId);
    expect(sessions.consume(active, key)?.target).toBe(actorId);
    expect(sessions.consume(active, key)).toBeUndefined();
    const modal = sessions.draft(active, "copy");
    time += 120001;
    expect(sessions.consume(active, modal)).toBeUndefined();
    const priorId = customId(active, "close");
    active.revision++;
    expect(customId(active, "close")).not.toBe(priorId);
    time += 600000;
    expect(sessions.get(active.id, guildId, actorId)).toBeUndefined();
  });
  it("serializes all 13 panel views in each language within Discord component limits", () => {
    const session = createSessions().open(guildId, actorId);
    session.category = "member-logs";
    session.setting = "verifyChannel";
    session.target = actorId;
    session.role = roleId;
    for (const language of ["en", "ru", "az"] as const) {
      for (const view of panelViews) {
        session.view = view;
        const data = panelLayout(
          language,
          session,
          new EmbedBuilder().setTitle("Test"),
          true,
          true,
          true,
        );
        expect(data.components.length).toBeLessThanOrEqual(5);
        const rows = data.components.map((row) => row.toJSON());
        expect(rows[0]?.components[0]).toMatchObject({
          options: expect.arrayContaining([
            {
              label: t(language, "entrance"),
              value: "entrance",
              default: view === "entrance",
            },
          ]),
        });
      }
    }
  });
  it("uses native entity selectors without static options in every applicable panel", () => {
    const session = createSessions().open(guildId, actorId);
    session.category = "role-logs";
    const render = () =>
      panelLayout(
        "az",
        session,
        new EmbedBuilder().setTitle("Test"),
        false,
        false,
        true,
        logId,
      ).components.flatMap((row) => row.toJSON().components);
    for (const view of ["logging", "moderate", "entrance"] as const) {
      session.view = view;
      for (const setting of view === "entrance"
        ? ["entranceChannel", "rulesChannel", "verifyChannel", "verifyLogs"]
        : [""]) {
        session.setting = setting;
        const channel = render().find(
          (item) => item.type === ComponentType.ChannelSelect,
        );
        expect(channel).toMatchObject({
          channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
          default_values: [{ id: logId, type: "channel" }],
        });
        expect(channel).not.toHaveProperty("options");
      }
    }
    session.view = "entrance";
    session.setting = "verified";
    expect(
      render().some((item) => item.type === ComponentType.RoleSelect),
    ).toBe(true);
    for (const view of ["members", "role", "moderate", "cases"] as const) {
      session.view = view;
      expect(
        render().some((item) => item.type === ComponentType.UserSelect),
      ).toBe(true);
      if (view === "role")
        expect(
          render().some((item) => item.type === ComponentType.RoleSelect),
        ).toBe(true);
    }
  });

  it("uses safe public URLs and renders honest localized verification", () => {
    expect(validatePublicUrl("https://esports.playprimetanki.com", true)).toBe(
      "https://esports.playprimetanki.com",
    );
    expect(
      validatePublicUrl(
        "https://esports.playprimetanki.com.example.test",
        true,
      ),
    ).toBeUndefined();
    expect(
      validatePublicUrl(
        "https://user:fixture@esports.playprimetanki.com",
        true,
      ),
    ).toBeUndefined();
    expect(
      validatePublicUrl(
        "https://cdn.discordapp.com/attachments/public/banner.png?ex=a&is=b&hm=c",
        false,
      ),
    ).toContain("banner.png");
    const draft = entranceMessage(
      { publicAz: true },
      "verification",
      "preview",
      true,
    );
    expect(draft.embeds[0]?.toJSON().fields).toHaveLength(3);
    expect(
      draft.embeds[0]
        ?.toJSON()
        .fields?.some((field) => field.value.includes(t("az", "pending"))),
    ).toBe(true);
    expect(draft.components[0]?.toJSON().components[0]).toMatchObject({
      style: 3,
      disabled: true,
    });
  });
});

describe("gateway normalizer", () => {
  it("uses the exact audit actor, ignores bot-generated changes, and discards sensitive text", () => {
    const role = {
      id: "event-1",
      action: AuditLogEvent.MemberRoleUpdate,
      executorId: actorId,
      targetId: testRoleId,
      changes: [
        {
          key: "$add",
          new: [{ id: roleId, name: "Never copy a display name" }],
        },
      ],
    };
    expect(normalizeAudit(role, botId)).toEqual([
      {
        eventKey: "audit:event-1:$add",
        category: "role-logs",
        action: "roleAdd",
        actorId,
        targetId: testRoleId,
        after: { roles: roleId },
      },
    ]);
    expect(normalizeAudit({ ...role, executorId: botId }, botId)).toEqual([]);
    const changed = normalizeAudit(
      {
        ...role,
        action: AuditLogEvent.ChannelUpdate,
        executorId: null,
        changes: [
          { key: "name", old: "Secret", new: "Private" },
          { key: "rate_limit_per_user", old: 0, new: 30 },
        ],
      },
      botId,
    );
    expect(changed[0]).toMatchObject({
      category: "moderation-logs",
      action: "slowmode",
      before: { rate_limit_per_user: 0 },
      after: { rate_limit_per_user: 30 },
    });
    expect(changed[0]).not.toHaveProperty("actorId");
    expect(JSON.stringify(changed)).not.toContain("Secret");
  });
});

describe("incremental persistence and entrance", () => {
  it("distinguishes duration changes and never describes elapsed time as remaining", () => {
    const start = new Date("2026-01-01T00:00:00Z");
    const previous = new Date("2026-01-01T00:10:00Z");
    const updated = new Date("2026-01-01T00:15:00Z");
    const notice = {
      id: "fixture",
      kind: "extend",
      actorId,
      targetId: otherId,
      caseNumber: null,
      expiresAt: updated,
      completedAt: new Date("2026-01-01T00:02:00Z"),
      data: {
        duration: 300,
        relatedId: "assignment",
        assignmentStartedAt: +start,
        previousExpiresAt: +previous,
      },
    };
    const context = {
      guildName: "Test eSports",
      playerName: "Player",
      roleName: "Muted",
    };
    const fields = (kind: string, now: Date) =>
      Object.fromEntries(
        renderPlayerNotification(
          { ...notice, kind },
          "en",
          context,
          undefined,
          now,
        )
          .toJSON()
          .fields!.map(({ name, value }) => [name, value]),
      );
    expect(fields("extend", notice.completedAt)).toMatchObject({
      "Previous total duration": "10 min",
      "Time added": "5 min",
      "Updated total duration": "15 min",
      "Previous expiration": "<t:1767226200:f>",
      "Updated expiration": "<t:1767226500:f>",
      "Time remaining": "<t:1767226500:R>",
    });
    const expired = fields("temporary.expired", updated);
    expect(expired).toMatchObject({ Role: "Muted", Status: "Expired" });
    expect(expired).not.toHaveProperty("Time remaining");
    expect(fields("cancel", notice.completedAt)).not.toHaveProperty("Expires");
  });
  it("persists DM outcomes and honors the target's saved language", async () => {
    await store.initialize(guildId);
    const send = vi
      .fn()
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("fixture"))
      .mockRejectedValueOnce(
        new DiscordAPIError(
          { code: 50007, message: "Cannot send messages to this user" },
          50007,
          403,
          "POST",
          "https://discord.com/api/v10/channels/test/messages",
          { files: undefined, body: undefined },
        ),
      );
    const getLanguage = vi
      .fn()
      .mockResolvedValueOnce("ru")
      .mockRejectedValueOnce(new Error("Language lookup unavailable"))
      .mockResolvedValue(undefined);
    const notify = createNotifications(store, logger, {
      actions: ["warn"],
      defaultLanguage: "en",
      getLanguage,
    });
    const guild = {
      id: guildId,
      name: "Test eSports",
      client: { users: { fetch: vi.fn().mockResolvedValue({ send }) } },
    } as unknown as Guild;
    const operation = {
      id: "a1a10000-0000-4000-8000-000000000001",
      actorId,
      targetId: otherId,
      kind: "warn",
      caseNumber: 2n,
      expiresAt: null,
      data: {},
      reason: "Staff-only reason",
    };
    await notify(guild, { ...operation, kind: "ban" });
    await Promise.all([notify(guild, operation), notify(guild, operation)]);
    await notify(guild, {
      ...operation,
      id: "a2a20000-0000-4000-8000-000000000002",
    });
    await notify(guild, {
      ...operation,
      id: "a3a30000-0000-4000-8000-000000000003",
    });
    expect(send).toHaveBeenCalledTimes(3);
    const payload = send.mock.calls[0]?.[0];
    expect(payload.embeds[0].toJSON().title).toBe("Вынесено предупреждение");
    expect(send.mock.calls[1]?.[0].embeds[0].toJSON().title).toBe(
      "Warning issued",
    );
    expect(JSON.stringify(payload)).not.toContain(operation.reason);
    const rows = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, "notification.warn"));
    expect(rows.map((row) => row.delivery).sort()).toEqual([
      "notification_blocked",
      "notification_failed",
      "notification_sent",
    ]);
  });
  const postgres = new PGlite();
  const db = drizzle(postgres);
  const store = createManagementStore(db as unknown as NodePgDatabase);
  const logging = createLogging(store, logger);
  beforeAll(async () => {
    const folder = new URL("../drizzle/", import.meta.url);
    // Apply the original schema first and seed a legacy preference before the incremental migration.
    const first = await readFile(
      new URL("0000_language_preferences.sql", folder),
      "utf8",
    );
    await postgres.exec(first.replaceAll("--> statement-breakpoint", ""));
    await postgres.exec(
      "insert into prime_manager.language_preferences values ('" +
        guildId +
        "','" +
        actorId +
        "','ru')",
    );
    // Drizzle's journal records the original migration so it only applies subsequent migrations.
    const journal = JSON.parse(
      await readFile(new URL("meta/_journal.json", folder), "utf8"),
    ) as { entries: { when: number }[] };
    await postgres.exec(
      "create schema drizzle;create table drizzle.__drizzle_migrations(id serial primary key, hash text not null, created_at bigint);",
    );
    await postgres.query(
      "insert into drizzle.__drizzle_migrations(hash,created_at) values ($1,$2)",
      ["fixture-original", journal.entries[0]?.when],
    );
    await migrate(db, { migrationsFolder: fileURLToPath(folder) });
    await store.initialize(guildId);
    await store.initialize(otherId);
  }, 15000);
  afterAll(() => postgres.close());

  it("preserves Russian records, persists Azerbaijani, and rejects unsupported locales", async () => {
    expect(
      (
        await db
          .select()
          .from(languagePreferences)
          .where(eq(languagePreferences.userId, actorId))
      )[0]?.language,
    ).toBe("ru");
    await db
      .update(languagePreferences)
      .set({ language: "az" })
      .where(
        and(
          eq(languagePreferences.guildId, guildId),
          eq(languagePreferences.userId, actorId),
        ),
      );
    expect(
      (
        await db
          .select()
          .from(languagePreferences)
          .where(eq(languagePreferences.userId, actorId))
      )[0]?.language,
    ).toBe("az");
    await expect(
      postgres.query(
        "update prime_manager.language_preferences set language='xx'",
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("configures a new text channel by fresh ID lookup and rejects invalid destinations and foreign targets", async () => {
    const botPermissions = P.ViewChannel | P.SendMessages | P.EmbedLinks;
    let actorPermissions = P.ViewChannel;
    let botInChannel = botPermissions;
    const channel = {
      id: logId,
      guildId,
      type: ChannelType.GuildText,
      isSendable: () => true,
      permissionsFor: (subject: { id: string }) =>
        new PermissionsBitField(
          subject.id === actorId ? actorPermissions : botInChannel,
        ),
    };
    const fetchChannel = vi.fn().mockResolvedValue(channel);
    const fetchMember = vi.fn(async ({ user }: { user: string }) => ({
      id: user,
      guild,
    }));
    const fetchRole = vi
      .fn()
      .mockResolvedValue({ id: roleId, guild: { id: otherId } });
    const guild = {
      id: guildId,
      client: { user: { id: botId } },
      channels: { fetch: fetchChannel, cache: new Collection() },
      members: { fetch: fetchMember },
      roles: { fetch: fetchRole },
    } as unknown as Guild;
    const actor = { id: actorId, guild } as GuildMember;
    expect(await logging.setChannel(guild, actor, "role-logs", logId)).toBe(
      channel,
    );
    expect(fetchChannel).toHaveBeenCalledWith(logId, { force: true });
    expect(fetchMember).toHaveBeenCalledWith({ user: botId, force: true });
    expect(await store.destination(guildId, "role-logs")).toBe(logId);
    actorPermissions = 0n;
    await expect(
      logging.setChannel(guild, actor, "role-logs", logId),
    ).rejects.toThrow("channelUnavailable");
    actorPermissions = P.ViewChannel;
    botInChannel = P.ViewChannel;
    await expect(
      logging.setChannel(guild, actor, "role-logs", logId),
    ).rejects.toThrow("channelBotPermissions");
    fetchChannel.mockResolvedValue({
      ...channel,
      type: ChannelType.GuildVoice,
    });
    await expect(
      logging.setChannel(guild, actor, "role-logs", logId),
    ).rejects.toThrow("channelType");
    fetchChannel.mockResolvedValue({ ...channel, guildId: otherId });
    await expect(
      logging.setChannel(guild, actor, "role-logs", logId),
    ).rejects.toThrow("channelUnavailable");
    fetchChannel.mockResolvedValue(null);
    await expect(
      logging.setChannel(guild, actor, "role-logs", logId),
    ).rejects.toThrow("channelUnavailable");
    await expect(selectedRole(guild, roleId)).rejects.toThrow("invalid");
    fetchMember.mockResolvedValueOnce({
      id: actorId,
      guild: { id: otherId } as Guild,
    });
    await expect(selectedMember(guild, actorId)).rejects.toThrow("invalid");
    expect(await store.destination(guildId, "role-logs")).toBe(logId);
  });

  it("deduplicates queued metadata, retries a 503, and does not send a disabled category", async () => {
    const event = {
      eventKey: "fixture:message",
      category: "message-logs" as const,
      action: "messageDelete",
      targetId: actorId,
    };
    expect(await logging.enqueue(guildId, event)).toBe(false);
    await logging.configure(guildId, "message-logs", {
      enabled: true,
      retentionDays: 7,
      language: "az",
    });
    await db
      .insert(logDestinations)
      .values({ guildId, category: "message-logs", channelId: logId });
    expect(await logging.enqueue(guildId, event)).toBe(true);
    expect(await logging.enqueue(guildId, event)).toBe(false);
    const error = new DiscordAPIError(
      { code: 0, message: "fixture" },
      0,
      503,
      "POST",
      "https://example.test",
      {},
    );
    const send = vi.fn().mockRejectedValueOnce(error).mockResolvedValue({});
    const guild = {
      id: guildId,
      members: { me: {} },
      channels: {
        fetch: vi.fn(async () => ({
          guildId,
          isTextBased: () => true,
          isSendable: () => true,
          permissionsFor: () => ({ has: () => true }),
          send,
        })),
      },
    } as unknown as Guild;
    await logging.drain(guild);
    const [queued] = await db
      .select()
      .from(gatewayLogs)
      .where(eq(gatewayLogs.eventKey, event.eventKey));
    expect(queued).toMatchObject({ delivery: "queued", attempts: 1 });
    await db
      .update(gatewayLogs)
      .set({ nextAttempt: new Date(0) })
      .where(eq(gatewayLogs.eventKey, event.eventKey));
    await logging.drain(guild);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]?.[0].nonce).toBe(send.mock.calls[1]?.[0].nonce);
    expect(
      (
        await db
          .select()
          .from(gatewayLogs)
          .where(eq(gatewayLogs.eventKey, event.eventKey))
      )[0]?.delivery,
    ).toBe("sent");
    await logging.configure(guildId, "message-logs", { enabled: false });
    expect(
      await logging.enqueue(guildId, {
        ...event,
        eventKey: "fixture:disabled",
      }),
    ).toBe(false);
  });

  it("enforces owner-bound panel revisions and binds a channel action to the original channel", async () => {
    const guild = {
      id: guildId,
      name: "Test guild",
      memberCount: 3,
      ownerId: actorId,
      members: {
        fetch: vi.fn(async ({ user }: { user: string }) => ({
          id: user,
          guild,
          permissions: new PermissionsBitField(P.Administrator),
          roles: { cache: new Collection() },
        })),
      },
    } as unknown as Guild;
    const management = createManagement(store, logger);
    const submit = vi
      .spyOn(management, "panelOperation")
      .mockResolvedValue(undefined);
    const manager = createManagerPanel(
      store,
      management,
      logging,
      createEntrance(store, logging, logger, false, guildId),
      () => ({ gateway: true, database: true }),
      vi.fn(),
      logger,
    );
    const editReply = vi.fn();
    await manager.open(
      {
        guild,
        guildId,
        user: { id: actorId },
        editReply,
      } as unknown as ChatInputCommandInteraction,
      "az",
    );
    const nav = editReply.mock.calls[0]?.[0].components[0].toJSON()
      .components[0].custom_id as string;
    const followUp = vi.fn();
    const showModal = vi.fn();
    const selection = {
      guild,
      guildId,
      user: { id: actorId },
      member: { roles: [] },
      memberPermissions: new PermissionsBitField(P.Administrator),
      channelId: logId,
      customId: nav,
      values: ["moderate"],
      editReply,
      followUp,
      showModal,
      deferred: true,
      isAnySelectMenu: () => true,
      isStringSelectMenu: () => true,
      isButton: () => false,
      isModalSubmit: () => false,
      isMessageComponent: () => true,
    };
    await manager.interact(
      {
        ...selection,
        user: { id: otherId },
      } as unknown as StringSelectMenuInteraction,
      "az",
    );
    expect(followUp).toHaveBeenCalledWith(
      expect.objectContaining({ content: t("az", "expired") }),
    );
    await manager.interact(
      selection as unknown as StringSelectMenuInteraction,
      "az",
    );
    const controls = editReply.mock.calls[1]?.[0].components.flatMap(
      (row: { toJSON(): { components: { custom_id: string }[] } }) =>
        row.toJSON().components,
    );
    const form = controls.find((item: { custom_id: string }) =>
      item.custom_id.includes(":choose-form:"),
    ).custom_id as string;
    await manager.interact(
      selection as unknown as StringSelectMenuInteraction,
      "az",
    );
    expect(followUp).toHaveBeenCalledTimes(2);
    await manager.interact(
      {
        ...selection,
        customId: form,
        values: ["purge"],
        deferred: false,
      } as unknown as StringSelectMenuInteraction,
      "az",
    );
    const modal = showModal.mock.calls[0]?.[0].toJSON();
    expect(modal.title).toBe("Mesajları toplu sil");
    const interaction = {
      guild,
      guildId,
      id: "panel-modal",
      user: { id: actorId },
      channelId: otherId,
      customId: modal.custom_id,
      deferred: true,
      editReply,
      isButton: () => false,
      isStringSelectMenu: () => false,
      isModalSubmit: () => true,
      isMessageComponent: () => false,
      fields: {
        getTextInputValue: (name: string) =>
          name === "reason" ? "Sınaq səbəbi" : "10",
      },
    } as unknown as ModalSubmitInteraction;
    await manager.interact(interaction, "az");
    expect(submit).toHaveBeenCalledExactlyOnceWith(interaction, "az", "purge", {
      target: logId,
      reason: "Sınaq səbəbi",
      amount: "10",
    });
  });

  it("keeps selections across renders and requires a one-use review before granting a temporary role", async () => {
    const guild = {
      id: guildId,
      name: "Test guild",
      memberCount: 3,
      ownerId: actorId,
      client: { user: { id: botId } },
    } as Guild;
    const role = {
      id: roleId,
      name: "Players",
      guild,
      managed: false,
      permissions: new PermissionsBitField(),
    };
    let departed = false;
    const member = (user: string) => ({
      id: user,
      guild,
      user: { username: user === otherId ? "player" : "staff" },
      displayName: user === otherId ? "Player Nick" : "Staff",
      permissions: new PermissionsBitField(
        user === otherId ? 0n : P.ManageRoles | P.ViewAuditLog,
      ),
      roles: {
        cache: new Collection(),
        highest: { comparePositionTo: () => (user === otherId ? -1 : 1) },
      },
      displayAvatarURL: () => "https://example.test/avatar.png",
    });
    Object.assign(guild, {
      members: {
        fetch: vi.fn(async ({ user }: { user: string }) =>
          user === otherId && departed ? null : member(user),
        ),
      },
      roles: { fetch: vi.fn(async () => role) },
      channels: {
        fetch: vi.fn(async (id?: string) => (id ? null : new Collection())),
      },
    });
    await db
      .insert(rolePolicies)
      .values({ guildId, roleId, assignable: true, protected: false })
      .onConflictDoNothing();
    const management = createManagement(store, logger);
    const submit = vi
      .spyOn(management, "panelOperation")
      .mockResolvedValue(undefined);
    const manager = createManagerPanel(
      store,
      management,
      logging,
      createEntrance(store, logging, logger, false, guildId),
      () => ({ gateway: true, database: true }),
      vi.fn(),
      logger,
    );
    const editReply = vi.fn();
    const followUp = vi.fn();
    const showModal = vi.fn();
    const base = {
      guild,
      guildId,
      user: { id: actorId },
      member: member(actorId),
      memberPermissions: new PermissionsBitField(P.ManageRoles),
      deferred: true,
      editReply,
      followUp,
      showModal,
      isMessageComponent: () => true,
    };
    const latest = () => editReply.mock.calls.at(-1)?.[0];
    const controls = () =>
      latest().components.flatMap(
        (row: { toJSON(): { components: { custom_id: string }[] } }) =>
          row.toJSON().components,
      );
    const cid = (action: string) =>
      controls().find((item: { custom_id: string }) =>
        item.custom_id.includes(":" + action + ":"),
      ).custom_id as string;
    const nav = (value: string) =>
      manager.interact(
        {
          ...base,
          customId: cid("navigate"),
          values: [value],
          isAnySelectMenu: () => true,
          isStringSelectMenu: () => true,
          isButton: () => false,
          isModalSubmit: () => false,
        } as unknown as StringSelectMenuInteraction,
        "az",
      );
    await manager.open(base as unknown as ChatInputCommandInteraction, "az");
    await nav("role");
    await manager.interact(
      {
        ...base,
        customId: cid("member"),
        values: [otherId],
        isAnySelectMenu: () => true,
        isStringSelectMenu: () => false,
        isButton: () => false,
        isModalSubmit: () => false,
        isUserSelectMenu: () => true,
      } as unknown as UserSelectMenuInteraction,
      "az",
    );
    await manager.interact(
      {
        ...base,
        customId: cid("role"),
        values: [roleId],
        isAnySelectMenu: () => true,
        isStringSelectMenu: () => false,
        isButton: () => false,
        isModalSubmit: () => false,
        isRoleSelectMenu: () => true,
      } as unknown as RoleSelectMenuInteraction,
      "az",
    );
    await nav("nav-refresh");
    expect(controls()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 5,
          default_values: [{ id: otherId, type: "user" }],
        }),
        expect.objectContaining({
          type: 6,
          default_values: [{ id: roleId, type: "role" }],
        }),
        expect.objectContaining({
          label: "Müvəqqəti rol ver",
          disabled: false,
        }),
      ]),
    );
    expect(
      latest()
        .embeds[0].toJSON()
        .fields.map((field: { value: string }) => field.value)
        .join("\n"),
    ).toContain("Player Nick");
    departed = true;
    await nav("nav-refresh");
    expect(controls()).toContainEqual(
      expect.objectContaining({ label: "Müvəqqəti rol ver", disabled: true }),
    );
    expect(
      controls().find((item: { type: number }) => item.type === 5),
    ).not.toHaveProperty("default_values");
    departed = false;
    await nav("temporary");
    expect(controls()).toContainEqual(
      expect.objectContaining({
        type: 5,
        default_values: [{ id: otherId, type: "user" }],
      }),
    );
    await manager.interact(
      {
        ...base,
        customId: cid("form-temp"),
        deferred: false,
        isButton: () => true,
        isStringSelectMenu: () => false,
        isModalSubmit: () => false,
      } as unknown as ButtonInteraction,
      "az",
    );
    const modal = showModal.mock.calls[0]?.[0].toJSON();
    expect(
      modal.components.some(
        (label: { component: { custom_id: string } }) =>
          label.component.custom_id === "unit",
      ),
    ).toBe(true);
    await manager.interact(
      {
        ...base,
        customId: modal.custom_id,
        isButton: () => false,
        isStringSelectMenu: () => false,
        isModalSubmit: () => true,
        fields: {
          getTextInputValue: (key: string) =>
            key === "reason" ? "Turnir sınağı" : "2",
          getStringSelectValues: () => ["h"],
        },
      } as unknown as ModalSubmitInteraction,
      "az",
    );
    expect(submit).not.toHaveBeenCalled();
    const confirm = {
      ...base,
      customId: cid("confirm-role"),
      isButton: () => true,
      isStringSelectMenu: () => false,
      isModalSubmit: () => false,
    } as unknown as ButtonInteraction;
    await manager.interact(confirm, "az");
    await manager.interact(confirm, "az");
    expect(submit).toHaveBeenCalledExactlyOnceWith(confirm, "az", "temp", {
      target: otherId,
      roleId,
      reason: "Turnir sınağı",
      duration: "2h",
    });
  });

  it("updates Logging Configuration after ID entry and sends a safe test log", async () => {
    const guild = {
      id: guildId,
      name: "Test guild",
      memberCount: 3,
      ownerId: actorId,
      client: { user: { id: botId } },
    } as Guild;
    const permissions = new PermissionsBitField(
      P.ViewChannel | P.SendMessages | P.EmbedLinks,
    );
    const actor = (user: string) => ({
      id: user,
      guild,
      user: { username: "staff" },
      displayName: "Staff",
      permissions,
      roles: { cache: new Collection() },
    });
    const send = vi.fn().mockResolvedValue({});
    const channel = {
      id: logId,
      guildId,
      name: "channel-logs",
      type: ChannelType.GuildText,
      isTextBased: () => true,
      isSendable: () => true,
      permissionsFor: () => permissions,
      send,
    };
    Object.assign(guild, {
      members: {
        me: actor(botId),
        fetch: vi.fn(async ({ user }: { user: string }) => actor(user)),
      },
      channels: { fetch: vi.fn().mockResolvedValue(channel) },
    });
    const manager = createManagerPanel(
      store,
      createManagement(store, logger),
      logging,
      createEntrance(store, logging, logger, false, guildId),
      () => ({ gateway: true, database: true }),
      vi.fn(),
      logger,
    );
    const editReply = vi.fn();
    const followUp = vi.fn();
    const showModal = vi.fn();
    const base = {
      guild,
      guildId,
      user: { id: actorId },
      member: actor(actorId),
      memberPermissions: permissions,
      deferred: true,
      editReply,
      followUp,
      showModal,
      isMessageComponent: () => true,
    };
    const latest = () => editReply.mock.calls.at(-1)?.[0];
    const controls = () =>
      latest().components.flatMap(
        (row: { toJSON(): { components: { custom_id: string }[] } }) =>
          row.toJSON().components,
      );
    const cid = (action: string) =>
      controls().find((item: { custom_id: string }) =>
        item.custom_id.includes(":" + action + ":"),
      ).custom_id as string;
    const select = (action: string, value: string) =>
      manager.interact(
        {
          ...base,
          customId: cid(action),
          values: [value],
          isAnySelectMenu: () => true,
          isStringSelectMenu: () => true,
          isButton: () => false,
          isModalSubmit: () => false,
        } as unknown as StringSelectMenuInteraction,
        "az",
      );
    await manager.open(base as unknown as ChatInputCommandInteraction, "az");
    await select("navigate", "logging");
    await select("category", "channel-logs");
    await manager.interact(
      {
        ...base,
        customId: cid("form-log-channel"),
        deferred: false,
        isButton: () => true,
        isStringSelectMenu: () => false,
        isModalSubmit: () => false,
      } as unknown as ButtonInteraction,
      "az",
    );
    const modal = showModal.mock.calls[0]?.[0].toJSON();
    expect(modal.custom_id).toContain(":submit-logging:");
    await manager.interact(
      {
        ...base,
        customId: modal.custom_id,
        isButton: () => false,
        isStringSelectMenu: () => false,
        isModalSubmit: () => true,
        fields: { getTextInputValue: () => logId },
      } as unknown as ModalSubmitInteraction,
      "az",
    );
    expect(latest().content).toContain(t("az", "logChannelSaved"));
    expect(latest().content).toContain("#channel-logs");
    expect(controls()).toContainEqual(
      expect.objectContaining({
        type: 8,
        default_values: [{ id: logId, type: "channel" }],
      }),
    );
    expect(await store.destination(guildId, "channel-logs")).toBe(logId);
    await manager.interact(
      {
        ...base,
        id: "test-log-once",
        customId: cid("test-log"),
        isButton: () => true,
        isStringSelectMenu: () => false,
        isModalSubmit: () => false,
        isAnySelectMenu: () => false,
      } as unknown as ButtonInteraction,
      "az",
    );
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        allowedMentions: { parse: [] },
        enforceNonce: true,
      }),
    );
    expect(latest().content).toContain("Sınaq jurnalı göndərildi");
  });

  it("publishes and updates both slots once and simulation grants only an isolated role", async () => {
    const roleAdd = vi.fn().mockResolvedValue(undefined);
    const channels = new Collection<string, ReturnType<typeof channel>>();
    const guild = {
      id: guildId,
      ownerId: actorId,
      client: { user: { id: botId } },
      channels: {
        fetch: vi.fn(async (id?: string) => (id ? channels.get(id) : channels)),
      },
      members: {
        me: { id: botId },
        fetch: vi.fn(async ({ user }: { user: string }) => ({
          id: user,
          guild,
          permissions: new PermissionsBitField(P.ManageRoles),
          roles: {
            highest: { comparePositionTo: () => 1 },
            cache: new Collection(),
            add: roleAdd,
          },
        })),
      },
      roles: {
        fetch: vi.fn(async (id: string) => ({
          id,
          guild,
          managed: false,
          permissions: new PermissionsBitField(),
        })),
      },
    } as unknown as Guild;
    const actor = {
      id: actorId,
      guild,
      permissions: new PermissionsBitField(P.Administrator),
    } as GuildMember;
    function channel(id: string) {
      const messages = new Collection<
        string,
        {
          id: string;
          author: { id: string };
          embeds: { footer?: { text: string } }[];
          edit: ReturnType<typeof vi.fn>;
        }
      >();
      const send = vi.fn(
        async (payload: ReturnType<typeof entranceMessage>) => {
          const response = {
            id: "message-" + id,
            author: { id: botId },
            embeds: payload.embeds.map((embed) => embed.toJSON()),
            edit: vi.fn().mockResolvedValue(undefined),
          };
          messages.set(response.id, response);
          return response;
        },
      );
      return {
        guildId,
        id,
        type: ChannelType.GuildText,
        isTextBased: () => true,
        isSendable: () => true,
        send,
        permissionOverwrites: { cache: new Collection() },
        permissionsFor: () => ({ has: () => true }),
        messages: {
          fetch: vi.fn(async (options: { message?: string }) =>
            options.message ? messages.get(options.message) : messages,
          ),
        },
      };
    }
    for (const id of [entranceId, rulesId, verificationId])
      channels.set(id, channel(id));
    const entrance = createEntrance(store, logging, logger, true, guildId);
    const disabled = createEntrance(store, logging, logger, false, guildId);
    await expect(
      disabled.simulate(guild, actor, "az", "simulation-off"),
    ).rejects.toThrow("denied");
    await expect(
      entrance.simulate(
        { ...guild, id: otherId } as Guild,
        actor,
        "az",
        "simulation-other",
      ),
    ).rejects.toThrow("denied");
    await expect(
      entrance.simulate(
        guild,
        {
          ...actor,
          id: otherId,
          permissions: new PermissionsBitField(),
        } as GuildMember,
        "az",
        "simulation-regular",
      ),
    ).rejects.toThrow("denied");
    await entrance.setChannel(guild, actor, "entranceChannel", entranceId);
    await entrance.setChannel(guild, actor, "rulesChannel", rulesId);
    await entrance.setChannel(guild, actor, "verifyChannel", verificationId);
    await entrance.setRole(guild, actor, "verified", roleId);
    await expect(
      entrance.setRole(guild, actor, "testRole", roleId),
    ).rejects.toThrow("invalid");
    await entrance.setRole(guild, actor, "testRole", testRoleId);
    await entrance.setPublicAz(guild, actor, true);
    await entrance.publish(guild, actor, "az", "publish-1");
    await entrance.publish(guild, actor, "az", "publish-2");
    expect(channels.get(entranceId)?.send).toHaveBeenCalledOnce();
    expect(channels.get(verificationId)?.send).toHaveBeenCalledOnce();
    expect(
      channels.get(entranceId)?.send.mock.results[0] &&
        (await channels.get(entranceId)?.send.mock.results[0]?.value)?.edit,
    ).toHaveBeenCalledOnce();
    expect(
      channels.get(verificationId)?.send.mock.results[0] &&
        (await channels.get(verificationId)?.send.mock.results[0]?.value)?.edit,
    ).toHaveBeenCalledOnce();
    const bindings = await entrance.bindings(guildId);
    expect(bindings).toHaveLength(2);
    const verify = bindings.find((row) => row.slot === "verification");
    await expect(
      entrance.publicRequest(
        guild,
        otherId,
        verificationId,
        "fake",
        "request-wrong",
      ),
    ).rejects.toThrow("invalid");
    await entrance.publicRequest(
      guild,
      otherId,
      verificationId,
      verify?.messageId ?? "",
      "request-right",
    );
    expect(roleAdd).not.toHaveBeenCalled();
    await entrance.simulate(guild, actor, "az", "simulation-safe");
    expect(roleAdd).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: testRoleId }),
      "Prime isolated verification simulation",
    );
    const tests = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, "verificationTest"));
    expect(tests.some((event) => event.state?.simulated === true)).toBe(true);
    expect((await db.select().from(entranceSettings))[0]?.config).toMatchObject(
      { verified: roleId, testRole: testRoleId, publicAz: true },
    );
  });
});
